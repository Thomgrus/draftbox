import { describe, expect, test } from "vitest";
import { parseClientId } from "../../src/domain/agent.ts";
import type { Prototype } from "../../src/domain/prototype.ts";
import {
  type PrototypeVersion,
  parseContentHash,
  parseManifest,
} from "../../src/domain/version.ts";
import { unwrap } from "../unwrap.ts";
import {
  always,
  deletedAt,
  hero,
  landing,
  type OpenStore,
  owner,
  portal,
  pricing,
  prototypeOf,
  publishIn,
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

const hashOf = (digit: string) => unwrap(parseContentHash(digit.repeat(64)));
// The contents of site, then that of redesign.
const [A, B, C, D] = [hashOf("a"), hashOf("b"), hashOf("c"), hashOf("d")];
// The first content of site, with a page of its own.
const shared = unwrap(
  parseManifest([
    { path: "index.html", hash: "e".repeat(64), size: 9 },
    { path: "css/site.css", hash: A, size: 120 },
  ]),
);
const claimedAt = new Date("2026-03-05T10:00:00.250Z");
// When the sweeps of these tests run, and a sweep after them.
const sweptAt = new Date("2026-04-02T10:00:00.500Z");
const later = new Date("2026-04-02T11:00:00.500Z");

// How long a sweep may ask for what it says it is removing to be removed,
// and how long it leaves it to another. A minute is more than a test
// lasts.
const SEND_TIME = 4 * 60 * 1000;
const REMOVAL_TIME = 10 * 60 * 1000;
const MINUTE = 60 * 1000;

// A sweep of what was claimed by an instant.
function times(claimedBy: Date) {
  return { claimedBy, sendTime: SEND_TIME, removalTime: REMOVAL_TIME };
}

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
    client: undefined,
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

// What a publication reads of hero before it looks at the storage.
async function removalOf(store: Store) {
  const removal = await store.versions.removal(hero.id);
  if (removal === undefined) throw new Error("no prototype");
  return removal;
}

export function prototypeVersionRepositoryContract(open: OpenStore): void {
  describe("PrototypeVersionRepository", () => {
    test("lists the latest versions of a prototype, the newest first, each with how many files it has and how much they take", async () => {
      const store = await withPrototypes(open);
      await publishIn(store, hero.id, () => version(hero, 1));
      await publishIn(store, hero.id, () => version(hero, 2, redesign));
      await publishIn(store, hero.id, () => version(hero, 3));
      await publishIn(store, pricing.id, () => version(pricing, 1));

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
      await publishIn(store, hero.id, () => version(hero, 1));

      expect(await store.versions.recent(pricing.id, 10)).toEqual([]);
      expect(await store.versions.recent(portal.id, 10)).toEqual([]);
    });

    test("tells the latest version of each of some prototypes, and nothing of one that has none, is not stored or was not asked about", async () => {
      const store = await withPrototypes(open);
      const other = prototypeOf("p4aaaaaaaaaa", landing);
      await store.prototypes.insert(other, always);
      // An agent published one, which changes nothing of what is told.
      const client = unwrap(parseClientId("https://agent.example/client"));
      await publishIn(store, hero.id, () => version(hero, 1));
      await publishIn(store, hero.id, () => ({ ...version(hero, 2), client }));
      await publishIn(store, pricing.id, () => version(pricing, 1));
      await publishIn(store, other.id, () => version(other, 1));

      const latest = await store.versions.latestOfEach([
        hero.id,
        pricing.id,
        portal.id,
      ]);

      expect(latest).toStrictEqual(
        new Map([
          [
            hero.id,
            {
              number: 2,
              createdAt: version(hero, 2).createdAt,
              pictured: false,
            },
          ],
          [
            pricing.id,
            {
              number: 1,
              createdAt: version(pricing, 1).createdAt,
              pictured: false,
            },
          ],
        ]),
      );
      expect(await store.versions.latestOfEach([])).toEqual(new Map());
    });

    test("keeps the client a version was published through, and none for a version a person published", async () => {
      const store = await withPrototypes(open);
      const client = unwrap(parseClientId("https://agent.example/client"));
      const through = { ...version(hero, 2, redesign), client };
      await publishIn(store, hero.id, () => version(hero, 1));
      const direct = await store.versions.latest(hero.id);

      await publishIn(store, hero.id, () => through);

      expect(direct).toStrictEqual(version(hero, 1));
      expect(await store.versions.latest(hero.id)).toStrictEqual(through);
      expect(
        (await store.versions.recent(hero.id, 2)).map((each) => each.client),
      ).toEqual([client, undefined]);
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

      const published = await publishIn(store, hero.id, (latest) => {
        asked.push(latest);
        return version(hero, 1);
      });

      expect(asked).toEqual([undefined]);
      expect(published).toEqual({ ok: true, value: version(hero, 1) });
      expect(await store.versions.latest(hero.id)).toEqual(version(hero, 1));
    });

    test("asks next with the latest version and stores the one after it", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.prototypes.insert(hero, always);
      await publishIn(store, hero.id, () => version(hero, 1));
      const asked: (PrototypeVersion | undefined)[] = [];

      const published = await publishIn(store, hero.id, (latest) => {
        asked.push(latest);
        return version(hero, 2, redesign);
      });

      expect(asked).toEqual([version(hero, 1)]);
      expect(published).toEqual({
        ok: true,
        value: version(hero, 2, redesign),
      });
      expect(await store.versions.latest(hero.id)).toEqual(
        version(hero, 2, redesign),
      );
    });

    test("stores nothing when next answers with the latest's number, whatever was removed since", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.prototypes.insert(hero, always);
      await publishIn(store, hero.id, () => version(hero, 1));
      await publishIn(store, hero.id, () => version(hero, 2, redesign));

      const published = await store.versions.publish(
        hero.id,
        () => version(hero, 2, site),
        -1n,
        9,
      );

      expect(published).toEqual({ ok: true, value: version(hero, 2, site) });
      expect(await store.versions.latest(hero.id)).toEqual(
        version(hero, 2, redesign),
      );
    });

    test("tells the removals of a prototype apart: what it answers changes when a sweep has removed contents, and at no other time", async () => {
      const store = await withPrototypes(open);
      const first = await store.versions.removal(hero.id);
      await store.versions.claim(hero.id, [A], claimedAt);
      await store.versions.claim(pricing.id, [D], claimedAt);
      await publishIn(store, hero.id, () => version(hero, 1));
      // Hero uses a: nothing of it is removed.
      const nothing = await sweeping(store, claimedAt);
      const unchanged = await store.versions.removal(hero.id);
      await store.versions.claim(hero.id, [D], claimedAt);

      const removed = await sweeping(store, claimedAt);

      expect(nothing.handed).toEqual([[pricing.id, [D]]]);
      expect(unchanged).toBe(first);
      expect(removed.handed).toEqual([[hero.id, [D]]]);
      expect(await store.versions.removal(hero.id)).not.toBe(first);
    });

    test("answers with a removal that no other prototype has, the one that gets the id of a deleted one included", async () => {
      const store = await withPrototypes(open);
      const first = await store.versions.removal(hero.id);
      const other = await store.versions.removal(pricing.id);
      await store.prototypes.delete(hero.id, () => deletedAt);
      const gone = await store.versions.removal(hero.id);
      await store.prototypes.sweep(deletedAt, async () => {});
      await store.prototypes.insert(hero, always);

      const again = await store.versions.removal(hero.id);

      expect(first).toBeTypeOf("bigint");
      expect(other).not.toBe(first);
      expect(gone).toBeUndefined();
      expect(await store.versions.removal(portal.id)).toBeUndefined();
      expect(again).toBeTypeOf("bigint");
      expect(again).not.toBe(first);
    });

    test("stores nothing of a version when a sweep has removed contents of the prototype since its removal was read", async () => {
      const store = await withPrototypes(open);
      await publishIn(store, hero.id, () => version(hero, 1));
      await store.versions.claim(hero.id, [D], claimedAt);
      const seen = await removalOf(store);
      await sweeping(store, claimedAt);
      const next = () => version(hero, 2, redesign);

      const published = await store.versions.publish(hero.id, next, seen, 9);

      expect(published).toEqual({ ok: false, error: "files-missing" });
      expect(await store.versions.latest(hero.id)).toEqual(version(hero, 1));
      expect(await publishIn(store, hero.id, next)).toEqual({
        ok: true,
        value: version(hero, 2, redesign),
      });
    });

    test("holds nothing of the database while the storage removes: meanwhile a version that names a content being removed is not stored, a content being removed is not claimed, and the rest goes on", async () => {
      const store = await withPrototypes(open);
      await store.versions.claim(hero.id, [D], claimedAt);
      const meanwhile: unknown[] = [];

      const swept = await store.versions.sweep(
        times(claimedAt),
        async () => async () => {
          meanwhile.push(
            await publishIn(store, hero.id, () => version(hero, 1, redesign)),
            await store.versions.claim(hero.id, [A, D], sweptAt),
            await store.versions.claim(hero.id, [A], sweptAt),
            await publishIn(store, hero.id, () => version(hero, 1)),
          );
        },
      );

      expect(meanwhile).toEqual([
        { ok: false, error: "files-missing" },
        { ok: false, error: "removal-under-way" },
        { ok: true, value: undefined },
        { ok: true, value: version(hero, 1) },
      ]);
      expect(swept).toEqual({ removed: 1, failures: [] });
      // Once removed, it is claimed and published as any content.
      expect(await store.versions.claim(hero.id, [D], sweptAt)).toEqual({
        ok: true,
        value: undefined,
      });
      expect(
        await publishIn(store, hero.id, () => version(hero, 2, redesign)),
      ).toMatchObject({ ok: true });
    });

    test("keeps the versions of each prototype apart", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.prototypes.insert(hero, always);
      await store.prototypes.insert(pricing, always);
      await publishIn(store, hero.id, () => version(hero, 1));
      await publishIn(store, hero.id, () => version(hero, 2));
      const asked: (PrototypeVersion | undefined)[] = [];

      await publishIn(store, pricing.id, (latest) => {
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
          publishIn(store, hero.id, (latest) =>
            version(hero, (latest?.number ?? 0) + 1),
          ),
        ),
      );

      expect(
        published.map((each) => unwrap(each).number).sort((a, b) => a - b),
      ).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
      expect(await store.versions.latest(hero.id)).toEqual(version(hero, 9));
    });

    test.each([
      ["was never stored", async () => {}],
      [
        "was deleted",
        async (store: Store) => {
          await store.prototypes.insert(hero, always);
          await publishIn(store, hero.id, () => version(hero, 1));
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

        const published = await store.versions.publish(
          hero.id,
          () => {
            asked = true;
            return version(hero, 1);
          },
          0n,
          9,
        );

        expect(published).toEqual({ ok: false, error: "prototype-not-found" });
        expect(asked).toBe(false);
        expect(await store.versions.latest(hero.id)).toBeUndefined();
      },
    );

    test("publishes nothing for a prototype deleted since its removal was read, nor for the one that then gets its id", async () => {
      const store = await withPrototypes(open);
      const seen = await removalOf(store);
      await store.prototypes.delete(hero.id, () => deletedAt);
      const next = () => version(hero, 1);

      const gone = await store.versions.publish(hero.id, next, seen, 9);
      await store.prototypes.sweep(deletedAt, async () => {});
      await store.prototypes.insert(hero, always);
      const again = await store.versions.publish(hero.id, next, seen, 9);

      expect(gone).toEqual({ ok: false, error: "prototype-not-found" });
      expect(again).toEqual({ ok: false, error: "files-missing" });
      expect(await store.versions.latest(hero.id)).toBeUndefined();
    });

    test("keeps the latest versions of a prototype, as many as it may, and drops the others", async () => {
      const store = await withPrototypes(open);
      await publishIn(store, hero.id, () => version(hero, 1), 2);
      await publishIn(store, pricing.id, () => version(pricing, 1), 2);

      await publishIn(store, hero.id, () => version(hero, 2), 2);
      const full = await store.versions.recent(hero.id, 9);
      await publishIn(store, hero.id, () => version(hero, 3, redesign), 2);

      expect(full.map(({ number }) => number)).toEqual([2, 1]);
      expect(
        (await store.versions.recent(hero.id, 9)).map(({ number }) => number),
      ).toEqual([3, 2]);
      expect(await store.versions.latest(hero.id)).toEqual(
        version(hero, 3, redesign),
      );
      expect(await store.versions.recent(pricing.id, 9)).toHaveLength(1);
    });

    test("drops every version past those a prototype may keep, when it kept more before", async () => {
      const store = await withPrototypes(open);
      for (const number of [1, 2, 3, 4]) {
        await publishIn(store, hero.id, () => version(hero, number));
      }

      await publishIn(store, hero.id, () => version(hero, 5), 2);

      expect(
        (await store.versions.recent(hero.id, 9)).map(({ number }) => number),
      ).toEqual([5, 4]);
    });

    // What a sweep hands over, by prototype, the hashes in order, when it
    // looks at what was claimed by an instant and takes over nothing.
    async function sweeping(store: Store, claimedBy: Date) {
      const handed: [unknown, readonly string[]][] = [];
      const swept = await store.versions.sweep(
        times(claimedBy),
        async () => async (id, hashes) => {
          handed.push([id, hashes.toSorted()]);
        },
      );
      expect(swept.failures).toEqual([]);
      return { count: swept.removed, handed };
    }

    const before = (instant: Date) => new Date(instant.getTime() - 1);

    test("leaves to the sweep the contents of the versions it drops, from the instant the new version was created at, and hands over those no version uses", async () => {
      const store = await withPrototypes(open);
      await publishIn(store, hero.id, () => version(hero, 1), 2);
      await publishIn(store, hero.id, () => version(hero, 2, shared), 2);
      const third = version(hero, 3, redesign);
      await publishIn(store, hero.id, () => third, 2);

      const early = await sweeping(store, before(third.createdAt));
      const due = await sweeping(store, third.createdAt);
      const again = await sweeping(store, third.createdAt);

      expect(early).toEqual({ count: 0, handed: [] });
      // The first version had a, b and c, and the second keeps a.
      expect(due).toEqual({
        count: 2,
        handed: [[hero.id, [B, C]]],
      });
      expect(again).toEqual({ count: 0, handed: [] });
    });

    test("leaves nothing to the sweep while it drops no version", async () => {
      const store = await withPrototypes(open);
      await publishIn(store, hero.id, () => version(hero, 1), 2);
      const second = version(hero, 2, redesign);
      await publishIn(store, hero.id, () => second, 2);

      expect(await sweeping(store, second.createdAt)).toEqual({
        count: 0,
        handed: [],
      });
    });

    test("hands the sweep a claimed content that no version uses, once the instant it was claimed from has come", async () => {
      const store = await withPrototypes(open);

      const claimed = await store.versions.claim(hero.id, [B, A], claimedAt);
      const early = await sweeping(store, before(claimedAt));
      const due = await sweeping(store, claimedAt);
      const again = await sweeping(store, claimedAt);

      expect(claimed).toEqual({ ok: true, value: undefined });
      expect(early).toEqual({ count: 0, handed: [] });
      expect(due).toEqual({ count: 2, handed: [[hero.id, [A, B]]] });
      expect(again).toEqual({ count: 0, handed: [] });
    });

    test("forgets a claimed content that a version uses, without handing it over", async () => {
      const store = await withPrototypes(open);
      await publishIn(store, hero.id, () => version(hero, 1, redesign));
      await publishIn(store, pricing.id, () => version(pricing, 1));
      // Pricing uses a, b and c: hero does not.
      await store.versions.claim(hero.id, [A, D], claimedAt);
      await store.versions.claim(pricing.id, [A], claimedAt);

      const due = await sweeping(store, claimedAt);
      const again = await sweeping(store, claimedAt);

      expect(due).toEqual({ count: 1, handed: [[hero.id, [A]]] });
      expect(again).toEqual({ count: 0, handed: [] });
    });

    test.each([
      ["a later claim", [0, 1]],
      ["an earlier claim", [1, 0]],
    ])(
      "keeps the later instant of a content claimed twice, after %s",
      async (_, order) => {
        const store = await withPrototypes(open);
        const instants = [claimedAt, new Date(claimedAt.getTime() + 1)];
        for (const index of order) {
          const from = instants[index];
          if (from === undefined) throw new Error("no instant");
          await store.versions.claim(hero.id, [A], from);
        }

        const early = await sweeping(store, claimedAt);
        const due = await sweeping(store, new Date(claimedAt.getTime() + 1));

        expect(early).toEqual({ count: 0, handed: [] });
        expect(due).toEqual({ count: 1, handed: [[hero.id, [A]]] });
      },
    );

    test("keeps the later instant of a content that was claimed and that a dropped version had", async () => {
      const store = await withPrototypes(open);
      await publishIn(store, hero.id, () => version(hero, 1), 1);
      const second = version(hero, 2, redesign);
      const later = new Date(second.createdAt.getTime() + 1);
      await store.versions.claim(hero.id, [A], later);
      await store.versions.claim(hero.id, [B], before(second.createdAt));

      await publishIn(store, hero.id, () => second, 1);
      const early = await sweeping(store, before(second.createdAt));
      const due = await sweeping(store, second.createdAt);
      const last = await sweeping(store, later);

      expect(early).toEqual({ count: 0, handed: [] });
      expect(due).toEqual({ count: 2, handed: [[hero.id, [B, C]]] });
      expect(last).toEqual({ count: 1, handed: [[hero.id, [A]]] });
    });

    test("claims once a content named twice", async () => {
      const store = await withPrototypes(open);

      const claimed = await store.versions.claim(hero.id, [A, B, A], claimedAt);

      expect(claimed).toEqual({ ok: true, value: undefined });
      expect(await sweeping(store, claimedAt)).toEqual({
        count: 2,
        handed: [[hero.id, [A, B]]],
      });
    });

    test("claims no content, and does not fail", async () => {
      const store = await withPrototypes(open);

      expect(await store.versions.claim(hero.id, [], claimedAt)).toEqual({
        ok: true,
        value: undefined,
      });
      expect(await sweeping(store, claimedAt)).toEqual({
        count: 0,
        handed: [],
      });
    });

    test.each([
      ["was never stored", async () => {}],
      [
        "was deleted",
        async (store: Store) => {
          await store.prototypes.insert(hero, always);
          await store.versions.claim(hero.id, [B], claimedAt);
          await store.prototypes.delete(hero.id, () => new Date());
        },
      ],
    ])(
      "claims nothing for a prototype that %s, and sweeps nothing of it",
      async (_, arrange) => {
        const store = await open();
        await store.spaces.insert(landing, owner, always);
        await arrange(store);

        const claimed = await store.versions.claim(hero.id, [A], claimedAt);

        expect(claimed).toEqual({ ok: false, error: "prototype-not-found" });
        expect(await sweeping(store, claimedAt)).toEqual({
          count: 0,
          handed: [],
        });
      },
    );

    test("sweeps the contents of each prototype apart", async () => {
      const store = await withPrototypes(open);
      await publishIn(store, hero.id, () => version(hero, 1));
      await store.versions.claim(hero.id, [A, D], claimedAt);
      await store.versions.claim(pricing.id, [A], claimedAt);

      const { count, handed } = await sweeping(store, claimedAt);

      expect(count).toBe(2);
      expect(handed.toSorted()).toEqual([
        [hero.id, [D]],
        [pricing.id, [A]],
      ]);
    });

    test("sweeps more contents of a prototype than it looks at at once", async () => {
      const store = await withPrototypes(open);
      const many = Array.from({ length: 201 }, (_, index) =>
        unwrap(parseContentHash(index.toString(16).padStart(64, "0"))),
      );
      await store.versions.claim(hero.id, many, claimedAt);

      const { count, handed } = await sweeping(store, claimedAt);

      expect(count).toBe(201);
      expect(handed.flatMap(([, hashes]) => hashes).toSorted()).toEqual(many);
    });

    test("keeps as being removed what the storage did not remove, goes on with the other prototypes and tells what failed", async () => {
      const store = await withPrototypes(open);
      await store.versions.claim(hero.id, [A, B], claimedAt);
      await store.versions.claim(pricing.id, [C], claimedAt);
      const failure = new Error("storage is down");
      const handed: unknown[] = [];

      const failed = await store.versions.sweep(
        times(claimedAt),
        async () => async (id, hashes) => {
          handed.push([id, hashes.toSorted()]);
          if (id === hero.id) throw failure;
        },
      );
      const claimed = await store.versions.claim(hero.id, [B], sweptAt);
      const soon = await sweeping(store, claimedAt);

      expect(handed).toEqual([
        [hero.id, [A, B]],
        [pricing.id, [C]],
      ]);
      expect(failed).toEqual({ removed: 1, failures: [failure] });
      expect(claimed).toEqual({ ok: false, error: "removal-under-way" });
      expect(soon).toEqual({ count: 0, handed: [] });
    });

    // A sweep that began removing a content of hero and did not end.
    async function abandoned(store: Store) {
      await store.versions.claim(hero.id, [A], claimedAt);
      await store.versions.sweep(times(claimedAt), async () => async () => {
        throw new Error("storage is down");
      });
    }

    test("asks and waits for the removal of each prototype before it writes down that it is removing anything of it", async () => {
      const store = await withPrototypes(open);
      await store.versions.claim(hero.id, [A], claimedAt);
      await store.versions.claim(pricing.id, [B], claimedAt);
      const found: unknown[] = [];

      await store.versions.sweep(times(claimedAt), async () => {
        // Claimed again as they were, unless they are being removed.
        const claimed = [
          await store.versions.claim(hero.id, [A], claimedAt),
          await store.versions.claim(pricing.id, [B], claimedAt),
        ];
        return async (id) => {
          found.push([id, ...claimed.map((each) => each.ok)]);
          throw new Error("storage is down");
        };
      });

      expect(found).toEqual([
        [hero.id, true, true],
        [pricing.id, false, true],
      ]);
    });

    test("counts since when the contents of each prototype are being removed apart", async () => {
      const store = await withPrototypes(open);
      await store.versions.claim(hero.id, [A], claimedAt);
      await store.versions.claim(pricing.id, [B], claimedAt);
      await store.versions.sweep(times(claimedAt), async () => async (id) => {
        // Time goes by before the next prototype is begun on.
        if (id === hero.id) await store.age(REMOVAL_TIME - MINUTE);
        throw new Error("storage is down");
      });
      await store.age(MINUTE);
      const handed: unknown[] = [];

      await store.versions.sweep(
        times(claimedAt),
        async () => async (id, hashes) => {
          handed.push([id, hashes]);
        },
      );

      // Begun on after most of that time went by, pricing is not taken
      // over.
      expect(handed).toEqual([[hero.id, [A]]]);
    });

    test("tells a removal that the contents are its own to remove until the send time is over, and no longer", async () => {
      const store = await withPrototypes(open);
      await store.versions.claim(hero.id, [A, B], claimedAt);
      const told: unknown[] = [];

      await store.versions.sweep(
        times(claimedAt),
        async () => async (_, __, held) => {
          await store.age(SEND_TIME - MINUTE);
          told.push(await held());
          await store.age(MINUTE);
          told.push(await held());
        },
      );

      expect(told).toEqual([true, false]);
    });

    test("tells a removal that the contents are no longer its own once another sweep took one of them over, whatever that one then does", async () => {
      const store = await withPrototypes(open);
      await store.versions.claim(hero.id, [A, B], claimedAt);
      const told: unknown[] = [];

      await store.versions.sweep(
        // It may send for longer than the tests make go by: only whose the
        // contents are tells it no.
        { ...times(claimedAt), sendTime: 2 * REMOVAL_TIME },
        async () => async (_, __, held) => {
          told.push(await held());
          await store.age(REMOVAL_TIME);
          told.push(await held());
          await store.versions.sweep(times(claimedAt), async () => async () => {
            throw new Error("storage is down");
          });
          told.push(await held());
        },
      );

      expect(told).toEqual([true, true, false]);
    });

    test("tells of no failure when a removal rejects once another sweep took its contents over: they are that one's to tell of", async () => {
      const store = await withPrototypes(open);
      await store.versions.claim(hero.id, [A], claimedAt);
      const failure = new Error("storage is down");
      const others: unknown[] = [];

      const slow = await store.versions.sweep(
        times(claimedAt),
        async () => async () => {
          await store.age(REMOVAL_TIME);
          others.push(
            await store.versions.sweep(
              times(claimedAt),
              async () => async () => {
                throw failure;
              },
            ),
          );
          throw new Error("out of time");
        },
      );

      expect(slow).toEqual({ removed: 0, failures: [] });
      expect(others).toEqual([{ removed: 0, failures: [failure] }]);
    });

    test("tells a removal that the contents are no longer its own, and of no failure when it rejects, once their prototype was deleted", async () => {
      const store = await withPrototypes(open);
      await store.versions.claim(hero.id, [A], claimedAt);
      const told: unknown[] = [];

      const swept = await store.versions.sweep(
        times(claimedAt),
        async () => async (_, __, held) => {
          await store.prototypes.delete(hero.id, () => later);
          told.push(await held());
          throw new Error("out of time");
        },
      );

      expect(told).toEqual([false]);
      expect(swept).toEqual({ removed: 0, failures: [] });
    });

    test("takes over what a sweep has been removing for the removal time, and no sooner", async () => {
      const store = await withPrototypes(open);
      await abandoned(store);
      const handed: unknown[] = [];
      const taking = () =>
        store.versions.sweep(
          times(claimedAt),
          async () => async (id, hashes) => {
            handed.push([id, hashes]);
          },
        );

      await store.age(REMOVAL_TIME - MINUTE);
      const early = await taking();
      await store.age(MINUTE);
      const due = await taking();

      expect(early).toEqual({ removed: 0, failures: [] });
      expect(due).toEqual({ removed: 1, failures: [] });
      expect(handed).toEqual([[hero.id, [A]]]);
      expect(await store.versions.claim(hero.id, [A], later)).toEqual({
        ok: true,
        value: undefined,
      });
    });

    test("forgets nothing of what another sweep took over from it", async () => {
      const store = await withPrototypes(open);
      await store.versions.claim(hero.id, [A], claimedAt);
      let others = 0;

      const slow = await store.versions.sweep(
        times(claimedAt),
        async () => async () => {
          await store.age(REMOVAL_TIME);
          // The other sweep takes the content over and does not end.
          const other = await store.versions.sweep(
            times(claimedAt),
            async () => async () => {
              others += 1;
              throw new Error("storage is down");
            },
          );
          expect(other.removed).toBe(0);
        },
      );

      expect(slow).toEqual({ removed: 1, failures: [] });
      expect(others).toBe(1);
      // Still what the other sweep says it is removing.
      expect(await store.versions.claim(hero.id, [A], later)).toEqual({
        ok: false,
        error: "removal-under-way",
      });
    });
  });
}
