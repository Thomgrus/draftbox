import { describe, expect, test } from "vitest";
import {
  always,
  clients,
  hero,
  landing,
  type OpenStore,
  owner,
  portal,
  pricing,
  prototypeOf,
} from "./store.ts";

export function prototypeRepositoryContract(open: OpenStore): void {
  describe("PrototypeRepository", () => {
    test("stores a prototype and finds it by its id", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);

      const inserted = await store.prototypes.insert(hero, always);

      expect(inserted).toEqual({ ok: true, value: undefined });
      expect(await store.prototypes.findById(hero.id)).toEqual(hero);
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
  });
}
