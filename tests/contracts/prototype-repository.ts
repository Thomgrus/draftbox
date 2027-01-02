import { describe, expect, test } from "vitest";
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
  prototypeOf,
  viewer,
  visit,
} from "./store.ts";

const portalOfLanding = prototypeOf("p8aaaaaaaaaa", landing, "Portal");

export function prototypeRepositoryContract(open: OpenStore): void {
  describe("PrototypeRepository", () => {
    test("stores a prototype and finds it by its id", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);

      const inserted = await store.prototypes.insert(hero, always);

      expect(inserted).toEqual({ ok: true, value: undefined });
      expect(await store.prototypes.findById(hero.id)).toEqual(hero);
    });

    test("stores no prototype in a space that is not stored, whatever it may hold", async () => {
      const store = await open();
      await store.spaces.insert(clients, owner, always);
      let asked = false;

      const inserted = await store.prototypes.insert(hero, () => {
        asked = true;
        return true;
      });

      expect(inserted).toEqual({ ok: false, error: "space-not-found" });
      expect(asked).toBe(false);
      expect(await store.prototypes.findById(hero.id)).toBeUndefined();
    });

    test("finds no prototype under an id that is not stored", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.prototypes.insert(hero, always);

      expect(await store.prototypes.findById(pricing.id)).toBeUndefined();
    });

    test("refuses a taken id and keeps the prototype that has it", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.spaces.insert(clients, owner, always);
      await store.prototypes.insert(hero, always);

      const inserted = await store.prototypes.insert(
        prototypeOf(hero.id, clients, "Another label"),
        always,
      );

      expect(inserted).toEqual({ ok: false, error: "prototype-id-taken" });
      expect(await store.prototypes.findById(hero.id)).toEqual(hero);
      expect(await store.prototypes.findBySpace(clients.slug)).toEqual([]);
    });

    test("finds the prototypes of one space", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.spaces.insert(clients, owner, always);
      await store.prototypes.insert(hero, always);
      await store.prototypes.insert(portal, always);
      await store.prototypes.insert(pricing, always);

      const found = await store.prototypes.findBySpace(landing.slug);

      expect(found).toHaveLength(2);
      expect(found).toEqual(expect.arrayContaining([hero, pricing]));
    });

    test("finds no prototype in a space that is not stored", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.prototypes.insert(hero, always);

      expect(await store.prototypes.findBySpace(clients.slug)).toEqual([]);
    });

    test("tells mayAdd how many prototypes the space holds, leaving out those of other spaces", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.spaces.insert(clients, owner, always);
      await store.prototypes.insert(hero, always);
      await store.prototypes.insert(portal, always);
      const told: number[] = [];

      await store.prototypes.insert(pricing, (held) => {
        told.push(held);
        return true;
      });

      expect(told).toEqual([1]);
    });

    test("stores nothing when mayAdd refuses", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);

      const inserted = await store.prototypes.insert(hero, () => false);

      expect(inserted).toEqual({ ok: false, error: "too-many-prototypes" });
      expect(await store.prototypes.findBySpace(landing.slug)).toEqual([]);
    });

    test("stores one of the prototypes added at once to a space that may hold one", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      const added = Array.from({ length: 20 }, (_, index) =>
        prototypeOf(`atonce${index}`.padEnd(12, "x"), landing),
      );

      const inserted = await Promise.all(
        added.map((each) => store.prototypes.insert(each, (held) => held < 1)),
      );

      expect(inserted.filter((result) => result.ok)).toHaveLength(1);
      expect(await store.prototypes.findBySpace(landing.slug)).toHaveLength(1);
    });

    test("opens a prototype to anyone for the owner of its space alone, since the first instant they asked, until they take it back", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.spaces.insert(clients, guest, always);
      for (const one of [hero, pricing, portal]) {
        await store.prototypes.insert(one, always);
      }
      const anyone = (day: number) =>
        ({ kind: "anyone", since: new Date(Date.UTC(2026, 3, day)) }) as const;
      const invited = { kind: "invited" } as const;
      const { prototypes } = store;

      expect(await prototypes.open(hero.id, guest, anyone(1))).toBe(false);
      expect(await prototypes.open(portal.id, owner, anyone(1))).toBe(false);
      expect(await prototypes.open(portalOfLanding.id, owner, anyone(1))).toBe(
        false,
      );
      expect(await prototypes.findById(hero.id)).toEqual(hero);

      expect(await prototypes.open(hero.id, owner, anyone(2))).toBe(true);
      expect(await prototypes.open(hero.id, owner, anyone(3))).toBe(false);
      const opened = { ...hero, openTo: anyone(2) };
      expect(await prototypes.findById(hero.id)).toEqual(opened);
      expect(await prototypes.findBySpace(landing.slug)).toEqual(
        expect.arrayContaining([opened, pricing]),
      );
      expect(await prototypes.findById(portal.id)).toEqual(portal);

      expect(await prototypes.open(hero.id, guest, invited)).toBe(false);
      expect(await prototypes.findById(hero.id)).toEqual(opened);
      expect(await prototypes.open(hero.id, owner, invited)).toBe(true);
      expect(await prototypes.open(hero.id, owner, invited)).toBe(false);
      expect(await prototypes.findById(hero.id)).toEqual(hero);
    });

    test("deletes a prototype with its versions, what shares it and the prototype sessions at its address", async () => {
      const store = await inUse(open);

      const deleted = await store.prototypes.delete(hero.id, () => deletedAt);

      expect(deleted).toBe(true);
      expect(await store.prototypes.findById(hero.id)).toBeUndefined();
      expect(await store.versions.latest(hero.id)).toBeUndefined();
      expect(await store.prototypeSessions.find(atHero)).toBeUndefined();
      expect(await store.access.find(landing.slug)).toEqual({
        owner,
        viewers: new Set([viewer]),
        prototypeViewers: new Map([[pricing.id, new Set([guest])]]),
      });
    });

    test("leaves the other prototypes of the space as they were", async () => {
      const store = await inUse(open);

      await store.prototypes.delete(hero.id, () => deletedAt);

      expect(await store.prototypes.findBySpace(landing.slug)).toEqual([
        pricing,
      ]);
      expect(await store.versions.latest(pricing.id)).toMatchObject({
        number: 1,
        files,
      });
      expect(await store.prototypeSessions.find(atPricing)).toEqual({
        sessionId: visit,
        prototypeId: pricing.id,
      });
    });

    test("deletes a prototype that nothing depends on", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.prototypes.insert(hero, always);

      expect(await store.prototypes.delete(hero.id, () => deletedAt)).toBe(
        true,
      );
      expect(await store.prototypes.findBySpace(landing.slug)).toEqual([]);
    });

    test("deletes nothing under an id that is not stored, which stays free", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.prototypes.insert(pricing, always);

      let asked = false;

      const deleted = await store.prototypes.delete(hero.id, () => {
        asked = true;
        return deletedAt;
      });

      expect(deleted).toBe(false);
      expect(asked).toBe(false);
      expect(await store.prototypes.findBySpace(landing.slug)).toEqual([
        pricing,
      ]);
      expect(await store.prototypes.insert(hero, always)).toEqual({
        ok: true,
        value: undefined,
      });
    });

    test("deletes a prototype once", async () => {
      const store = await inUse(open);
      await store.prototypes.delete(hero.id, () => deletedAt);

      expect(await store.prototypes.delete(hero.id, () => deletedAt)).toBe(
        false,
      );
    });

    test("gives the id of a deleted prototype to no other, in any space", async () => {
      const store = await inUse(open);
      await store.spaces.insert(clients, owner, always);
      await store.prototypes.delete(hero.id, () => deletedAt);

      const inserted = await store.prototypes.insert(
        prototypeOf(hero.id, clients, "Another"),
        always,
      );

      expect(inserted).toEqual({ ok: false, error: "prototype-id-taken" });
      expect(await store.prototypes.findById(hero.id)).toBeUndefined();
      expect(await store.prototypes.findBySpace(clients.slug)).toEqual([]);
    });

    test("counts a deleted prototype no more in what its space holds", async () => {
      const store = await inUse(open);
      await store.prototypes.delete(hero.id, () => deletedAt);
      const counted: number[] = [];

      await store.prototypes.insert(
        prototypeOf("p9aaaaaaaaaa", landing),
        (held) => {
          counted.push(held);
          return true;
        },
      );

      expect(counted).toEqual([1]);
    });

    test("sweeps the deletions made by an instant, the earliest first, and frees their ids", async () => {
      const store = await inUse(open);
      await store.prototypes.insert(portalOfLanding, always);
      const later = new Date(deletedAt.getTime() + 1);
      await store.prototypes.delete(pricing.id, () => later);
      await store.prototypes.delete(portalOfLanding.id, () => deletedAt);
      await store.prototypes.delete(
        hero.id,
        () => new Date(deletedAt.getTime() - 1),
      );
      const removed: unknown[] = [];

      const swept = await store.prototypes.sweep(deletedAt, async (id) => {
        removed.push(id);
      });

      expect(swept).toEqual({ swept: 2, failures: [] });
      expect(removed).toEqual([hero.id, portalOfLanding.id]);
      expect(await store.prototypes.insert(hero, always)).toEqual({
        ok: true,
        value: undefined,
      });
      expect(await store.prototypes.insert(pricing, always)).toEqual({
        ok: false,
        error: "prototype-id-taken",
      });
    });

    test("sweeps nothing when no deletion is old enough", async () => {
      const store = await inUse(open);
      await store.prototypes.delete(hero.id, () => deletedAt);
      let asked = false;

      const swept = await store.prototypes.sweep(
        new Date(deletedAt.getTime() - 1),
        async () => {
          asked = true;
        },
      );

      expect(swept).toEqual({ swept: 0, failures: [] });
      expect(asked).toBe(false);
    });

    test("keeps a deletion whose removal fails, goes on with those after it and tells what failed", async () => {
      const store = await inUse(open);
      await store.prototypes.insert(portalOfLanding, always);
      const later = new Date(deletedAt.getTime() + 1);
      await store.prototypes.delete(hero.id, () => deletedAt);
      await store.prototypes.delete(pricing.id, () => later);
      await store.prototypes.delete(portalOfLanding.id, () => later);
      const failure = new Error("storage is down");
      const asked: unknown[] = [];

      const failed = await store.prototypes.sweep(later, async (id) => {
        asked.push(id);
        if (id !== portalOfLanding.id) throw failure;
      });

      expect(asked).toEqual([hero.id, pricing.id, portalOfLanding.id]);
      expect(failed).toEqual({ swept: 1, failures: [failure, failure] });
      expect(await store.prototypes.sweep(later, async () => {})).toEqual({
        swept: 2,
        failures: [],
      });
    });
  });
}
