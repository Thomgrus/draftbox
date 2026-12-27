import { describe, expect, test } from "vitest";
import { grant } from "../../src/domain/access.ts";
import {
  always,
  atHero,
  atPricing,
  clients,
  deletedAt,
  files,
  guest,
  hero,
  inUse,
  landing,
  type OpenStore,
  owner,
  portal,
  pricing,
  publishIn,
  space,
  viewer,
  visit,
} from "./store.ts";

export function spaceRepositoryContract(open: OpenStore): void {
  describe("SpaceRepository", () => {
    test("stores a space with the access of a space just founded", async () => {
      const store = await open();

      const inserted = await store.spaces.insert(landing, owner, always);

      expect(inserted).toEqual({ ok: true, value: undefined });
      expect(await store.spaces.findBySlugs([landing.slug])).toEqual([landing]);
      expect(await store.access.find(landing.slug)).toEqual({
        owner,
        viewers: new Set(),
        prototypeViewers: new Map(),
      });
    });

    test("refuses a taken slug and keeps the space that has it", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);

      const inserted = await store.spaces.insert(
        space(landing.slug, "Another name"),
        viewer,
        always,
      );

      expect(inserted).toEqual({ ok: false, error: "slug-taken" });
      expect(await store.spaces.findBySlugs([landing.slug])).toEqual([landing]);
      expect((await store.access.find(landing.slug))?.owner).toBe(owner);
    });

    test("finds the stored spaces among the slugs asked for", async () => {
      const store = await open();
      const unknown = space("zzzzzzzzzzzz");
      const other = space("b1b2c3d4e5f6", "Not asked for");
      await store.spaces.insert(landing, owner, always);
      await store.spaces.insert(clients, owner, always);
      await store.spaces.insert(other, owner, always);

      const found = await store.spaces.findBySlugs([
        clients.slug,
        unknown.slug,
        landing.slug,
      ]);

      expect(found).toHaveLength(2);
      expect(found).toEqual(expect.arrayContaining([landing, clients]));
    });

    test("finds a space once when its slug is asked for twice", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);

      const found = await store.spaces.findBySlugs([
        landing.slug,
        landing.slug,
      ]);

      expect(found).toEqual([landing]);
    });

    test("finds nothing when no slug is asked for", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);

      expect(await store.spaces.findBySlugs([])).toEqual([]);
    });

    test("gives a space another name, and changes nothing else of it or of another", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.spaces.insert(clients, owner, always);
      await store.access.update(landing.slug, (access) =>
        grant(access, owner, viewer, { scope: "space" }),
      );
      const renamed = space(landing.slug, "Landing pages, again");

      expect(await store.spaces.rename(landing.slug, renamed.name)).toBe(true);

      expect(await store.spaces.findBySlugs([landing.slug])).toEqual([renamed]);
      expect(await store.spaces.findBySlugs([clients.slug])).toEqual([clients]);
      expect(await store.access.find(landing.slug)).toEqual({
        owner,
        viewers: new Set([viewer]),
        prototypeViewers: new Map(),
      });
    });

    test("renames no space when none has the slug", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);

      const renamed = await store.spaces.rename(clients.slug, clients.name);

      expect(renamed).toBe(false);
      expect(
        await store.spaces.findBySlugs([landing.slug, clients.slug]),
      ).toEqual([landing]);
    });

    test("deletes a space with who views it and its prototypes, each with its versions, what shares it and the prototype sessions at its address", async () => {
      const store = await inUse(open);

      const deleted = await store.spaces.delete(landing.slug, () => deletedAt);

      expect(deleted).toBe(true);
      expect(await store.spaces.findBySlugs([landing.slug])).toEqual([]);
      expect(await store.access.find(landing.slug)).toBeUndefined();
      expect(await store.access.rolesOf(owner)).toEqual(new Map());
      expect(await store.access.rolesOf(viewer)).toEqual(new Map());
      expect(await store.access.sharedWith(guest)).toEqual(new Set());
      expect(await store.prototypes.findBySpace(landing.slug)).toEqual([]);
      for (const prototype of [hero, pricing]) {
        expect(await store.prototypes.findById(prototype.id)).toBeUndefined();
        expect(await store.versions.latest(prototype.id)).toBeUndefined();
      }
      expect(await store.prototypeSessions.find(atHero)).toBeUndefined();
      expect(await store.prototypeSessions.find(atPricing)).toBeUndefined();
    });

    test("leaves the other spaces as they were, and the session of who was there", async () => {
      const store = await inUse(open);
      await store.spaces.insert(clients, owner, always);
      await store.prototypes.insert(portal, always);
      await publishIn(store, portal.id, () => ({
        prototypeId: portal.id,
        number: 1,
        files,
        createdAt: deletedAt,
        client: undefined,
      }));
      await store.access.update(clients.slug, (access) =>
        grant(access, owner, viewer, { scope: "space" }),
      );

      await store.spaces.delete(landing.slug, () => deletedAt);

      expect(
        await store.spaces.findBySlugs([landing.slug, clients.slug]),
      ).toEqual([clients]);
      expect(await store.access.find(clients.slug)).toEqual({
        owner,
        viewers: new Set([viewer]),
        prototypeViewers: new Map(),
      });
      expect(await store.prototypes.findBySpace(clients.slug)).toEqual([
        portal,
      ]);
      expect(await store.versions.latest(portal.id)).toMatchObject({ files });
      expect(await store.sessions.find(visit)).toMatchObject({ email: viewer });
    });

    test("leaves the files of every prototype of a deleted space to the sweep, at one instant, and their ids taken until then", async () => {
      const store = await inUse(open);
      await store.spaces.insert(clients, owner, always);
      const again = { ...hero, spaceId: clients.slug };
      let instants = 0;

      await store.spaces.delete(landing.slug, () => {
        instants += 1;
        return deletedAt;
      });
      const taken = await store.prototypes.insert(again, always);
      const early: unknown[] = [];
      const before = await store.prototypes.sweep(
        new Date(deletedAt.getTime() - 1),
        async (id) => {
          early.push(id);
        },
      );
      const removed: unknown[] = [];
      const swept = await store.prototypes.sweep(deletedAt, async (id) => {
        removed.push(id);
      });

      expect(instants).toBe(1);
      expect(taken).toEqual({ ok: false, error: "prototype-id-taken" });
      expect([before.swept, early]).toEqual([0, []]);
      expect(swept).toEqual({ swept: 2, failures: [] });
      expect(removed).toEqual([hero.id, pricing.id]);
      expect(await store.prototypes.insert(again, always)).toEqual({
        ok: true,
        value: undefined,
      });
    });

    test("deletes a space that holds nothing, which its owner owns no more", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      const told: number[] = [];

      expect(await store.spaces.delete(landing.slug, () => deletedAt)).toBe(
        true,
      );
      await store.spaces.insert(clients, owner, (owned) => {
        told.push(owned);
        return true;
      });

      expect(told).toEqual([0]);
      expect(await store.prototypes.sweep(deletedAt, async () => {})).toEqual({
        swept: 0,
        failures: [],
      });
    });

    test("deletes nothing under a slug that is not stored", async () => {
      const store = await inUse(open);
      let asked = false;

      const deleted = await store.spaces.delete(clients.slug, () => {
        asked = true;
        return deletedAt;
      });

      expect(deleted).toBe(false);
      expect(asked).toBe(false);
      expect(await store.spaces.findBySlugs([landing.slug])).toEqual([landing]);
      expect(await store.prototypes.findBySpace(landing.slug)).toHaveLength(2);
    });

    test("tells mayFound how many spaces the owner owns, leaving out those of others and those the owner views", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.spaces.insert(clients, viewer, always);
      await store.access.update(clients.slug, (access) =>
        grant(access, viewer, owner, { scope: "space" }),
      );
      const told: number[] = [];

      await store.spaces.insert(space("b1b2c3d4e5f6"), owner, (owned) => {
        told.push(owned);
        return true;
      });

      expect(told).toEqual([1]);
    });

    test("stores nothing when mayFound refuses", async () => {
      const store = await open();

      const inserted = await store.spaces.insert(landing, owner, () => false);

      expect(inserted).toEqual({ ok: false, error: "too-many-spaces" });
      expect(await store.spaces.findBySlugs([landing.slug])).toEqual([]);
    });

    test("stores one of the spaces founded at once by an owner who may own one", async () => {
      const store = await open();
      const founded = Array.from({ length: 20 }, (_, index) =>
        space(`atonce${index}`.padEnd(12, "x")),
      );

      const inserted = await Promise.all(
        founded.map((each) =>
          store.spaces.insert(each, owner, (owned) => owned < 1),
        ),
      );

      expect(inserted.filter((result) => result.ok)).toHaveLength(1);
      expect(
        await store.spaces.findBySlugs(founded.map((each) => each.slug)),
      ).toHaveLength(1);
    });
  });
}
