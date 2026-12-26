import { describe, expect, test } from "vitest";
import {
  parsePrototypeSessionId,
  parseSessionId,
} from "../../src/domain/session.ts";
import { parseManifest } from "../../src/domain/version.ts";
import { unwrap } from "../unwrap.ts";
import {
  always,
  clients,
  guest,
  hero,
  landing,
  type OpenStore,
  owner,
  portal,
  pricing,
  prototypeOf,
  viewer,
} from "./store.ts";

export const deletedAt = new Date("2026-04-01T12:00:00.321Z");
const portalOfLanding = prototypeOf("p8aaaaaaaaaa", landing, "Portal");
export const files = unwrap(
  parseManifest([{ path: "index.html", hash: "a".repeat(64), size: 120 }]),
);
export const visit = unwrap(parseSessionId("a".repeat(64)));
export const atHero = unwrap(parsePrototypeSessionId("b".repeat(64)));
export const atPricing = unwrap(parsePrototypeSessionId("c".repeat(64)));

// A storage where two prototypes of a space each have a version, someone
// they are shared with and a prototype session at their address.
export async function inUse(open: OpenStore) {
  const store = await open();
  await store.spaces.insert(landing, owner, always);
  await store.sessions.insert(visit, {
    email: viewer,
    openedAt: deletedAt,
    lastSeenAt: deletedAt,
  });
  for (const [prototype, session] of [
    [hero, atHero],
    [pricing, atPricing],
  ] as const) {
    await store.prototypes.insert(prototype, always);
    await store.versions.publish(prototype.id, () => ({
      prototypeId: prototype.id,
      number: 1,
      files,
      createdAt: deletedAt,
    }));
    await store.prototypeSessions.insert(session, {
      sessionId: visit,
      prototypeId: prototype.id,
    });
  }
  await store.access.update(landing.slug, () => ({
    ok: true,
    value: {
      owner,
      viewers: new Set([viewer]),
      prototypeViewers: new Map([
        [hero.id, new Set([guest])],
        [pricing.id, new Set([guest])],
      ]),
    },
  }));
  return store;
}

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

      expect(swept).toBe(2);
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

      expect(swept).toBe(0);
      expect(asked).toBe(false);
    });

    test("keeps the deletion whose removal fails and those after it, and fails the same way", async () => {
      const store = await inUse(open);
      const later = new Date(deletedAt.getTime() + 1);
      await store.prototypes.delete(hero.id, () => deletedAt);
      await store.prototypes.delete(pricing.id, () => later);
      const failure = new Error("storage is down");
      const asked: unknown[] = [];

      const failed = store.prototypes.sweep(later, async (id) => {
        asked.push(id);
        if (id === pricing.id) throw failure;
      });

      await expect(failed).rejects.toBe(failure);
      expect(asked).toEqual([hero.id, pricing.id]);
      expect(await store.prototypes.sweep(later, async () => {})).toBe(1);
    });
  });
}
