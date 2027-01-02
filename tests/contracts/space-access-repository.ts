import { describe, expect, test } from "vitest";
import type { SpaceAccess } from "../../src/domain/access.ts";
import { type Email, parseEmail } from "../../src/domain/email.ts";
import type { Holdings } from "../../src/domain/listed-space.ts";
import type { NewPrototype, PrototypeId } from "../../src/domain/prototype.ts";
import type { Result } from "../../src/domain/result.ts";
import type { SpaceSlug } from "../../src/domain/space.ts";
import { pictureOf } from "../picture.ts";
import { unwrap } from "../unwrap.ts";
import {
  always,
  clients,
  files,
  guest,
  hero,
  landing,
  type OpenStore,
  owner,
  portal,
  pricing,
  prototypeOf,
  publishIn,
  type Store,
  space,
  viewer,
} from "./store.ts";

const stored = { ok: true, value: undefined };

function to(access: SpaceAccess): () => Result<SpaceAccess, never> {
  return () => ({ ok: true, value: access });
}

export function spaceAccessRepositoryContract(open: OpenStore): void {
  describe("SpaceAccessRepository", () => {
    test("finds no access for a space that is not stored", async () => {
      const store = await open();

      expect(await store.access.find(landing.slug)).toBeUndefined();
    });

    test("hands the stored access to change and stores what it returns", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.prototypes.insert(hero, always);
      await store.prototypes.insert(pricing, always);
      const shared: SpaceAccess = {
        owner,
        viewers: new Set([viewer]),
        prototypeViewers: new Map([
          [hero.id, new Set([guest, viewer])],
          [pricing.id, new Set([guest])],
        ]),
      };
      const seen: SpaceAccess[] = [];

      const first = await store.access.update(landing.slug, to(shared));
      const second = await store.access.update(landing.slug, (current) => {
        seen.push(current);
        return { ok: true, value: current };
      });

      expect(first).toEqual(stored);
      expect(second).toEqual(stored);
      expect(seen).toEqual([shared]);
      expect(await store.access.find(landing.slug)).toEqual(shared);
    });

    test("replaces the stored access: what change leaves out is gone", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.prototypes.insert(hero, always);
      await store.access.update(
        landing.slug,
        to({
          owner,
          viewers: new Set([viewer, guest]),
          prototypeViewers: new Map([[hero.id, new Set([viewer, guest])]]),
        }),
      );
      const reduced: SpaceAccess = {
        owner,
        viewers: new Set([guest]),
        prototypeViewers: new Map([[hero.id, new Set([guest])]]),
      };

      await store.access.update(landing.slug, to(reduced));

      expect(await store.access.find(landing.slug)).toEqual(reduced);
    });

    test("lets nobody view a prototype whose last viewer is taken away", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.prototypes.insert(hero, always);
      await store.access.update(
        landing.slug,
        to({
          owner,
          viewers: new Set(),
          prototypeViewers: new Map([[hero.id, new Set([guest])]]),
        }),
      );

      await store.access.update(
        landing.slug,
        to({
          owner,
          viewers: new Set(),
          prototypeViewers: new Map([[hero.id, new Set()]]),
        }),
      );

      const access = await store.access.find(landing.slug);
      expect(access?.owner).toBe(owner);
      expect([...(access?.prototypeViewers.get(hero.id) ?? [])]).toEqual([]);
    });

    test("keeps the owner, whoever change names as one", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);

      await store.access.update(
        landing.slug,
        to({
          owner: guest,
          viewers: new Set([viewer]),
          prototypeViewers: new Map(),
        }),
      );

      expect(await store.access.find(landing.slug)).toEqual({
        owner,
        viewers: new Set([viewer]),
        prototypeViewers: new Map(),
      });
    });

    test.each([
      ["was never stored", async () => {}],
      [
        "is of another space",
        async (store: Store) => {
          await store.spaces.insert(clients, owner, always);
          await store.prototypes.insert(prototypeOf(hero.id, clients), always);
        },
      ],
      [
        "was deleted",
        async (store: Store) => {
          await store.prototypes.insert(hero, always);
          await store.prototypes.delete(hero.id, () => new Date());
        },
      ],
    ])(
      "refuses grants that name a prototype that %s, and stores nothing",
      async (_, arrange) => {
        const store = await open();
        await store.spaces.insert(landing, owner, always);
        await store.prototypes.insert(pricing, always);
        const before = {
          owner,
          viewers: new Set([viewer]),
          prototypeViewers: new Map([[pricing.id, new Set([guest])]]),
        };
        await store.access.update(landing.slug, to(before));
        await arrange(store);

        const updated = await store.access.update(
          landing.slug,
          to({
            owner,
            viewers: new Set(),
            prototypeViewers: new Map([
              [pricing.id, new Set([guest])],
              [hero.id, new Set([guest])],
            ]),
          }),
        );

        expect(updated).toEqual({ ok: false, error: "prototype-not-found" });
        expect(await store.access.find(landing.slug)).toEqual(before);
      },
    );

    test("takes grants that name, with no viewer, a prototype the space does not hold", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);

      const updated = await store.access.update(
        landing.slug,
        to({
          owner,
          viewers: new Set([viewer]),
          prototypeViewers: new Map([[hero.id, new Set()]]),
        }),
      );

      expect(updated).toEqual(stored);
      expect((await store.access.find(landing.slug))?.viewers).toEqual(
        new Set([viewer]),
      );
    });

    test("stores nothing for a space that is not stored", async () => {
      const store = await open();
      let asked = false;

      const updated = await store.access.update(landing.slug, (current) => {
        asked = true;
        return { ok: true, value: current };
      });

      expect(updated).toEqual({ ok: false, error: "space-not-found" });
      expect(asked).toBe(false);
      expect(await store.access.find(landing.slug)).toBeUndefined();
    });

    test("answers with the failure of change and stores nothing", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.access.update(
        landing.slug,
        to({ owner, viewers: new Set([viewer]), prototypeViewers: new Map() }),
      );

      const updated = await store.access.update(landing.slug, () => ({
        ok: false,
        error: "not-owner",
      }));
      const after = await store.access.update(landing.slug, (current) => ({
        ok: true,
        value: current,
      }));

      expect(updated).toEqual({ ok: false, error: "not-owner" });
      expect(after).toEqual(stored);
      expect(await store.access.find(landing.slug)).toEqual({
        owner,
        viewers: new Set([viewer]),
        prototypeViewers: new Map(),
      });
    });

    test("keeps the access of each space apart", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.spaces.insert(clients, viewer, always);
      await store.prototypes.insert(hero, always);
      await store.prototypes.insert(portal, always);
      const ofLanding: SpaceAccess = {
        owner,
        viewers: new Set([guest]),
        prototypeViewers: new Map([[hero.id, new Set([viewer])]]),
      };
      const ofClients: SpaceAccess = {
        owner: viewer,
        viewers: new Set([owner]),
        prototypeViewers: new Map([[portal.id, new Set([guest])]]),
      };

      await store.access.update(landing.slug, to(ofLanding));
      await store.access.update(clients.slug, to(ofClients));
      await store.access.update(landing.slug, to(ofLanding));

      expect(await store.access.find(landing.slug)).toEqual(ofLanding);
      expect(await store.access.find(clients.slug)).toEqual(ofClients);
    });

    test("loses none of the updates of one space made at once", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      const invited = Array.from({ length: 20 }, (_, i) =>
        unwrap(parseEmail(`invited-${i}@example.com`)),
      );

      const updates = await Promise.all(
        invited.map((email) =>
          store.access.update(landing.slug, (current) => ({
            ok: true,
            value: {
              ...current,
              viewers: new Set(current.viewers).add(email),
            },
          })),
        ),
      );

      expect(updates).toEqual(invited.map(() => stored));
      expect((await store.access.find(landing.slug))?.viewers).toEqual(
        new Set(invited),
      );
    });

    test("lists the role someone holds on each space they are a member of", async () => {
      const store = await open();
      const shared = space("b1b2c3d4e5f6", "Shared with a prototype only");
      const unrelated = space("c1b2c3d4e5f6", "Unrelated");
      await store.spaces.insert(landing, owner, always);
      await store.spaces.insert(clients, guest, always);
      await store.spaces.insert(shared, guest, always);
      await store.spaces.insert(unrelated, guest, always);
      await store.prototypes.insert({ ...hero, spaceId: shared.slug }, always);
      await store.access.update(
        clients.slug,
        to({
          owner: guest,
          viewers: new Set([owner, viewer]),
          prototypeViewers: new Map(),
        }),
      );
      await store.access.update(
        shared.slug,
        to({
          owner: guest,
          viewers: new Set(),
          prototypeViewers: new Map([[hero.id, new Set([owner])]]),
        }),
      );

      expect(await store.access.rolesOf(owner)).toEqual(
        new Map([
          [landing.slug, "owner"],
          [clients.slug, "viewer"],
        ]),
      );
      expect(await store.access.rolesOf(viewer)).toEqual(
        new Map([[clients.slug, "viewer"]]),
      );
    });

    test("lists no role for someone who is a member of no space", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);

      expect(await store.access.rolesOf(viewer)).toEqual(new Map());
    });

    test("lists an owner who is also among the viewers as the owner", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.access.update(
        landing.slug,
        to({ owner, viewers: new Set([owner]), prototypeViewers: new Map() }),
      );

      expect(await store.access.rolesOf(owner)).toEqual(
        new Map([[landing.slug, "owner"]]),
      );
    });

    test("lists the spaces shared with someone, whole or for one prototype, and no other", async () => {
      const store = await open();
      const shared = space("b1b2c3d4e5f6", "Shared with a prototype only");
      const unrelated = space("c1b2c3d4e5f6", "Unrelated");
      await store.spaces.insert(landing, owner, always);
      await store.spaces.insert(clients, guest, always);
      await store.spaces.insert(shared, guest, always);
      await store.spaces.insert(unrelated, guest, always);
      await store.prototypes.insert({ ...hero, spaceId: shared.slug }, always);
      await store.prototypes.insert(portal, always);
      await store.access.update(
        clients.slug,
        to({
          owner: guest,
          viewers: new Set([owner, viewer]),
          prototypeViewers: new Map([[portal.id, new Set([owner])]]),
        }),
      );
      await store.access.update(
        shared.slug,
        to({
          owner: guest,
          viewers: new Set(),
          prototypeViewers: new Map([[hero.id, new Set([owner])]]),
        }),
      );

      expect(await store.access.sharedWith(owner)).toEqual(
        new Set([clients.slug, shared.slug]),
      );
      expect(await store.access.sharedWith(viewer)).toEqual(
        new Set([clients.slug]),
      );
      expect(await store.access.sharedWith(guest)).toEqual(new Set());
    });

    test("does not list a space as shared with its owner, even one whose viewers name them", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.spaces.insert(clients, owner, always);
      await store.prototypes.insert(hero, always);
      await store.access.update(
        landing.slug,
        to({
          owner,
          viewers: new Set(),
          prototypeViewers: new Map([[hero.id, new Set([owner])]]),
        }),
      );
      await store.access.update(
        clients.slug,
        to({ owner, viewers: new Set([owner]), prototypeViewers: new Map() }),
      );

      expect(await store.access.sharedWith(owner)).toEqual(new Set());
    });

    test("tells what someone can view in each space, and when the last of that was published: all of it for its owner and its viewers, and for others what was shared with them alone", async () => {
      const store = await open();
      const empty = space("b1b2c3d4e5f6", "Empty");
      await store.spaces.insert(landing, owner, always);
      await store.spaces.insert(clients, owner, always);
      await store.spaces.insert(empty, owner, always);
      for (const prototype of [hero, pricing, portal]) {
        await store.prototypes.insert(prototype, always);
      }
      const publish = (id: PrototypeId, number: number, day: number) =>
        publishIn(store, id, () => ({
          prototypeId: id,
          number,
          files,
          createdAt: new Date(Date.UTC(2026, 1, day)),
          client: undefined,
        }));
      await publish(hero.id, 1, 1);
      await publish(hero.id, 2, 3);
      await publish(pricing.id, 1, 9);
      await store.access.update(
        empty.slug,
        to({ owner, viewers: new Set([viewer]), prototypeViewers: new Map() }),
      );
      await store.access.update(
        landing.slug,
        to({
          owner,
          viewers: new Set([viewer]),
          // To someone who views all of it too, which counts it once.
          prototypeViewers: new Map([[hero.id, new Set([guest, viewer])]]),
        }),
      );
      await store.access.update(
        clients.slug,
        to({
          owner,
          viewers: new Set(),
          prototypeViewers: new Map([[portal.id, new Set([guest])]]),
        }),
      );

      const on = (day: number) => ({
        last: new Date(Date.UTC(2026, 1, day)),
        pictured: [],
      });
      // Each is told of those that are public among what they can view.
      await store.prototypes.open(pricing.id, owner, {
        kind: "anyone",
        since: new Date("2026-03-01T00:00:00Z"),
      });
      const all = { prototypes: 2, madePublic: 1, published: on(9) };
      const one = { prototypes: 1, madePublic: 0, published: on(3) };
      const unpublished = {
        prototypes: 1,
        madePublic: 0,
        published: undefined,
      };
      expect(await store.access.viewableBy(owner, 3)).toStrictEqual(
        new Map<SpaceSlug, Holdings>([
          [landing.slug, all],
          [clients.slug, unpublished],
        ]),
      );
      expect(await store.access.viewableBy(viewer, 3)).toStrictEqual(
        new Map([[landing.slug, all]]),
      );
      expect(await store.access.viewableBy(guest, 3)).toStrictEqual(
        new Map<SpaceSlug, Holdings>([
          [landing.slug, one],
          [clients.slug, unpublished],
        ]),
      );
      expect(
        await store.access.viewableBy(unwrap(parseEmail("no@example.com")), 3),
      ).toEqual(new Map());
    });

    test("names the prototypes whose latest version is pictured, those someone can view alone, the one published last first and as many as asked", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      // By id, those of one instant, and the newest before.
      const named = (id: string) => prototypeOf(id.padEnd(12, "x"), landing);
      const a = named("pa");
      const b = named("pb");
      const c = named("pc");
      const d = named("pd");
      const e = named("pe");
      const f = named("pf");
      const newer = { ...c, createdAt: new Date(c.createdAt.getTime() + 1) };
      for (const prototype of [b, a, newer, d, e, f]) {
        await store.prototypes.insert(prototype, always);
      }
      const publish = async (
        { id }: NewPrototype,
        days: readonly number[],
        pictured: number | undefined,
      ) => {
        for (const [index, day] of days.entries()) {
          await publishIn(store, id, () => ({
            prototypeId: id,
            number: index + 1,
            files,
            createdAt: new Date(Date.UTC(2026, 1, day)),
            client: undefined,
          }));
        }
        if (pictured !== undefined) {
          await store.previews.keep(id, pictured, pictureOf(1));
        }
      };
      await publish(a, [5], 1);
      await publish(b, [5], 1);
      await publish(c, [5], 1);
      // Before the others at first, and after them since.
      await publish(d, [1, 7], 2);
      // Its picture is of a version that is not its latest any more.
      await publish(e, [2, 9], 1);
      await publish(f, [8], undefined);
      await store.access.update(
        landing.slug,
        to({
          owner,
          viewers: new Set([viewer]),
          prototypeViewers: new Map([
            [b.id, new Set([guest, viewer])],
            [d.id, new Set([guest])],
          ]),
        }),
      );
      const pictured = async (email: Email, most: number) =>
        (await store.access.viewableBy(email, most)).get(landing.slug)
          ?.published?.pictured;

      for (const member of [owner, viewer]) {
        expect(await pictured(member, 9)).toEqual([d.id, c.id, a.id, b.id]);
      }
      expect(await pictured(owner, 3)).toEqual([d.id, c.id, a.id]);
      expect(await pictured(guest, 3)).toEqual([d.id, b.id]);
    });
  });
}
