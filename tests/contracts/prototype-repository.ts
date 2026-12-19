import { describe, expect, test } from "vitest";
import {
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
      await store.spaces.insert(landing, owner);

      const inserted = await store.prototypes.insert(hero);

      expect(inserted).toEqual({ ok: true, value: undefined });
      expect(await store.prototypes.findById(hero.id)).toEqual(hero);
    });

    test("finds no prototype under an id that is not stored", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner);
      await store.prototypes.insert(hero);

      expect(await store.prototypes.findById(pricing.id)).toBeUndefined();
    });

    test("refuses a taken id and keeps the prototype that has it", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner);
      await store.spaces.insert(clients, owner);
      await store.prototypes.insert(hero);

      const inserted = await store.prototypes.insert(
        prototypeOf(hero.id, clients, "Another label"),
      );

      expect(inserted).toEqual({ ok: false, error: "prototype-id-taken" });
      expect(await store.prototypes.findById(hero.id)).toEqual(hero);
      expect(await store.prototypes.findBySpace(clients.slug)).toEqual([]);
    });

    test("finds the prototypes of one space", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner);
      await store.spaces.insert(clients, owner);
      await store.prototypes.insert(hero);
      await store.prototypes.insert(portal);
      await store.prototypes.insert(pricing);

      const found = await store.prototypes.findBySpace(landing.slug);

      expect(found).toHaveLength(2);
      expect(found).toEqual(expect.arrayContaining([hero, pricing]));
    });

    test("finds no prototype in a space that is not stored", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner);
      await store.prototypes.insert(hero);

      expect(await store.prototypes.findBySpace(clients.slug)).toEqual([]);
    });
  });
}
