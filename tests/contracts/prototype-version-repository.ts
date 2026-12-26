import { describe, expect, test } from "vitest";
import type { Prototype } from "../../src/domain/prototype.ts";
import {
  type PrototypeVersion,
  parseManifest,
} from "../../src/domain/version.ts";
import { unwrap } from "../unwrap.ts";
import {
  always,
  hero,
  landing,
  type OpenStore,
  owner,
  portal,
  pricing,
  type Store,
} from "./store.ts";

const site = unwrap(
  parseManifest([
    { path: "index.html", hash: "a".repeat(64), size: 120 },
    { path: "css/site.css", hash: "b".repeat(64), size: 0 },
    { path: "docs/Résumé (v2).pdf", hash: "c".repeat(64), size: 4_194_304 },
  ]),
);
const redesign = unwrap(
  parseManifest([{ path: "index.html", hash: "d".repeat(64), size: 7 }]),
);

function version(
  prototype: Prototype,
  number: number,
  files = site,
): PrototypeVersion {
  return {
    prototypeId: prototype.id,
    number,
    files,
    createdAt: new Date(`2026-03-0${number}T08:30:00.789Z`),
  };
}

// A storage where a space holds two prototypes.
async function withPrototypes(open: OpenStore) {
  const store = await open();
  await store.spaces.insert(landing, owner, always);
  await store.prototypes.insert(hero, always);
  await store.prototypes.insert(pricing, always);
  return store;
}

export function prototypeVersionRepositoryContract(open: OpenStore): void {
  describe("PrototypeVersionRepository", () => {
    test("lists the latest versions of a prototype, the newest first, each with how many files it has and how much they take", async () => {
      const store = await withPrototypes(open);
      await store.versions.publish(hero.id, () => version(hero, 1));
      await store.versions.publish(hero.id, () => version(hero, 2, redesign));
      await store.versions.publish(hero.id, () => version(hero, 3));
      await store.versions.publish(pricing.id, () => version(pricing, 1));

      const all = await store.versions.recent(hero.id, 3);
      const some = await store.versions.recent(hero.id, 2);

      expect(all).toEqual([
        {
          number: 3,
          createdAt: version(hero, 3).createdAt,
          files: 3,
          size: 4_194_424,
        },
        { number: 2, createdAt: version(hero, 2).createdAt, files: 1, size: 7 },
        {
          number: 1,
          createdAt: version(hero, 1).createdAt,
          files: 3,
          size: 4_194_424,
        },
      ]);
      expect(some).toEqual(all.slice(0, 2));
    });

    test("lists no version of a prototype that has none, or that is not stored", async () => {
      const store = await withPrototypes(open);
      await store.versions.publish(hero.id, () => version(hero, 1));

      expect(await store.versions.recent(pricing.id, 10)).toEqual([]);
      expect(await store.versions.recent(portal.id, 10)).toEqual([]);
    });

    test("has no latest version for a prototype with no version", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.prototypes.insert(hero, always);

      expect(await store.versions.latest(hero.id)).toBeUndefined();
    });

    test("stores the first version next answers with", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.prototypes.insert(hero, always);
      const asked: (PrototypeVersion | undefined)[] = [];

      const published = await store.versions.publish(hero.id, (latest) => {
        asked.push(latest);
        return version(hero, 1);
      });

      expect(asked).toEqual([undefined]);
      expect(published).toEqual(version(hero, 1));
      expect(await store.versions.latest(hero.id)).toEqual(version(hero, 1));
    });

    test("asks next with the latest version and stores the one after it", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.prototypes.insert(hero, always);
      await store.versions.publish(hero.id, () => version(hero, 1));
      const asked: (PrototypeVersion | undefined)[] = [];

      const published = await store.versions.publish(hero.id, (latest) => {
        asked.push(latest);
        return version(hero, 2, redesign);
      });

      expect(asked).toEqual([version(hero, 1)]);
      expect(published).toEqual(version(hero, 2, redesign));
      expect(await store.versions.latest(hero.id)).toEqual(
        version(hero, 2, redesign),
      );
    });

    test("stores nothing when next answers with the latest's number", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.prototypes.insert(hero, always);
      await store.versions.publish(hero.id, () => version(hero, 1));
      await store.versions.publish(hero.id, () => version(hero, 2, redesign));

      const published = await store.versions.publish(hero.id, () =>
        version(hero, 2, site),
      );

      expect(published).toEqual(version(hero, 2, site));
      expect(await store.versions.latest(hero.id)).toEqual(
        version(hero, 2, redesign),
      );
    });

    test("keeps the versions of each prototype apart", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.prototypes.insert(hero, always);
      await store.prototypes.insert(pricing, always);
      await store.versions.publish(hero.id, () => version(hero, 1));
      await store.versions.publish(hero.id, () => version(hero, 2));
      const asked: (PrototypeVersion | undefined)[] = [];

      await store.versions.publish(pricing.id, (latest) => {
        asked.push(latest);
        return version(pricing, 1, redesign);
      });

      expect(asked).toEqual([undefined]);
      expect(await store.versions.latest(hero.id)).toEqual(version(hero, 2));
      expect(await store.versions.latest(pricing.id)).toEqual(
        version(pricing, 1, redesign),
      );
    });

    test("gives each of the publications made at once its own number", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.prototypes.insert(hero, always);

      const published = await Promise.all(
        Array.from({ length: 9 }, () =>
          store.versions.publish(hero.id, (latest) =>
            version(hero, (latest?.number ?? 0) + 1),
          ),
        ),
      );

      expect(
        published.map((each) => each?.number ?? 0).sort((a, b) => a - b),
      ).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
      expect(await store.versions.latest(hero.id)).toEqual(version(hero, 9));
    });

    test.each([
      ["was never stored", async () => {}],
      [
        "was deleted",
        async (store: Store) => {
          await store.prototypes.insert(hero, always);
          await store.versions.publish(hero.id, () => version(hero, 1));
          await store.prototypes.delete(hero.id, () => new Date());
        },
      ],
    ])(
      "publishes nothing for a prototype that %s, without asking next",
      async (_, arrange) => {
        const store = await open();
        await store.spaces.insert(landing, owner, always);
        await arrange(store);
        let asked = false;

        const published = await store.versions.publish(hero.id, () => {
          asked = true;
          return version(hero, 1);
        });

        expect(published).toBeUndefined();
        expect(asked).toBe(false);
        expect(await store.versions.latest(hero.id)).toBeUndefined();
      },
    );
  });
}
