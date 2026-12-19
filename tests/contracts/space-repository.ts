import { describe, expect, test } from "vitest";
import {
  clients,
  landing,
  type OpenStore,
  owner,
  space,
  viewer,
} from "./store.ts";

export function spaceRepositoryContract(open: OpenStore): void {
  describe("SpaceRepository", () => {
    test("stores a space with the access of a space just founded", async () => {
      const store = await open();

      const inserted = await store.spaces.insert(landing, owner);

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
      await store.spaces.insert(landing, owner);

      const inserted = await store.spaces.insert(
        space(landing.slug, "Another name"),
        viewer,
      );

      expect(inserted).toEqual({ ok: false, error: "slug-taken" });
      expect(await store.spaces.findBySlugs([landing.slug])).toEqual([landing]);
      expect((await store.access.find(landing.slug))?.owner).toBe(owner);
    });

    test("finds the stored spaces among the slugs asked for", async () => {
      const store = await open();
      const unknown = space("zzzzzzzzzzzz");
      const other = space("b1b2c3d4e5f6", "Not asked for");
      await store.spaces.insert(landing, owner);
      await store.spaces.insert(clients, owner);
      await store.spaces.insert(other, owner);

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
      await store.spaces.insert(landing, owner);

      const found = await store.spaces.findBySlugs([
        landing.slug,
        landing.slug,
      ]);

      expect(found).toEqual([landing]);
    });

    test("finds nothing when no slug is asked for", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner);

      expect(await store.spaces.findBySlugs([])).toEqual([]);
    });
  });
}
