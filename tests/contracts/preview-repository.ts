import { describe, expect, test } from "vitest";
import type { Prototype } from "../../src/domain/prototype.ts";
import { pictureOf } from "../picture.ts";
import {
  always,
  deletedAt,
  files,
  hero,
  landing,
  type OpenStore,
  owner,
  portal,
  pricing,
  publishIn,
  type Store,
} from "./store.ts";

const TRIES = 2;
const picture = pictureOf(1);

// Publishes a version of a prototype, that day of March.
function publish(
  store: Store,
  { id: prototypeId }: Prototype,
  number: number,
  day: number,
  keep?: number,
) {
  const createdAt = new Date(Date.UTC(2026, 2, day));
  return publishIn(
    store,
    prototypeId,
    () => ({ prototypeId, number, files, createdAt, client: undefined }),
    keep,
  );
}

// A storage where each of two prototypes of a space has a version, the
// first one the later of the two.
async function withVersions(open: OpenStore) {
  const store = await open();
  await store.spaces.insert(landing, owner, always);
  await store.prototypes.insert(hero, always);
  await store.prototypes.insert(pricing, always);
  await publish(store, hero, 1, 5);
  await publish(store, pricing, 1, 4);
  return store;
}

export function previewRepositoryContract(open: OpenStore): void {
  describe("PreviewRepository", () => {
    test("misses the picture of each prototype that has a version, the one published last first", async () => {
      const store = await withVersions(open);

      expect(await store.previews.missing(TRIES)).toEqual([
        hero.id,
        pricing.id,
      ]);

      // By its latest version, were the first one older.
      await publish(store, pricing, 2, 6);
      expect(await store.previews.missing(TRIES)).toEqual([
        pricing.id,
        hero.id,
      ]);
    });

    test("misses by id those published at one instant, and none of a prototype without a version", async () => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      const third = { ...portal, spaceId: landing.slug };
      for (const prototype of [pricing, third, hero]) {
        await store.prototypes.insert(prototype, always);
      }
      await publish(store, pricing, 1, 5);
      await publish(store, hero, 1, 5);

      expect(await store.previews.missing(TRIES)).toEqual([
        hero.id,
        pricing.id,
      ]);
    });

    test("misses no picture that it keeps, until a newer version is published", async () => {
      const store = await withVersions(open);

      await store.previews.keep(hero.id, 1, picture);
      expect(await store.previews.missing(TRIES)).toEqual([pricing.id]);

      await publish(store, hero, 2, 6);
      expect(await store.previews.missing(TRIES)).toEqual([
        hero.id,
        pricing.id,
      ]);

      await store.previews.keep(hero.id, 2, picture);
      expect(await store.previews.missing(TRIES)).toEqual([pricing.id]);
    });

    test("gives a version up once it failed as many times as told, and tries the next version as many times", async () => {
      const store = await withVersions(open);

      await store.previews.noteFailure(hero.id, 1);
      expect(await store.previews.missing(TRIES)).toContain(hero.id);
      await store.previews.noteFailure(hero.id, 1);
      expect(await store.previews.missing(TRIES)).toEqual([pricing.id]);
      expect(await store.previews.missing(TRIES + 1)).toContain(hero.id);

      await publish(store, hero, 2, 6);
      await store.previews.noteFailure(hero.id, 2);
      expect(await store.previews.missing(TRIES)).toContain(hero.id);
      await store.previews.noteFailure(hero.id, 2);
      expect(await store.previews.missing(TRIES)).toEqual([pricing.id]);
    });

    test("keeps the picture of a version that had failed", async () => {
      const store = await withVersions(open);
      await store.previews.noteFailure(hero.id, 1);

      await store.previews.keep(hero.id, 1, picture);

      expect(await store.previews.missing(TRIES)).toEqual([pricing.id]);
    });

    test("counts no failure against a version that has its picture", async () => {
      const store = await withVersions(open);
      await store.previews.keep(hero.id, 1, picture);

      await store.previews.noteFailure(hero.id, 1);

      expect(await store.previews.missing(TRIES)).toEqual([pricing.id]);
    });

    test("stores nothing of a version once a newer one was pictured or failed", async () => {
      const store = await withVersions(open);
      await publish(store, hero, 2, 6);
      await publish(store, pricing, 2, 6);
      await store.previews.keep(hero.id, 2, picture);
      await store.previews.noteFailure(pricing.id, 2);

      for (const { id } of [hero, pricing]) {
        await store.previews.keep(id, 1, picture);
        await store.previews.noteFailure(id, 1);
      }

      // The one that failed is still known to have, once.
      expect(await store.previews.missing(1)).toEqual([]);
      expect(await store.previews.missing(TRIES)).toEqual([pricing.id]);
    });

    test("finds the picture of a version, and none of another version, of one that failed or of another prototype", async () => {
      const store = await withVersions(open);
      await publish(store, hero, 2, 6);
      await store.previews.keep(hero.id, 1, picture);
      await store.previews.noteFailure(pricing.id, 1);

      expect(await store.previews.find(hero.id, 1)).toEqual(picture);
      expect(await store.previews.find(hero.id, 2)).toBeUndefined();
      expect(await store.previews.find(pricing.id, 1)).toBeUndefined();

      await store.previews.keep(hero.id, 2, pictureOf(2));
      expect(await store.previews.find(hero.id, 1)).toBeUndefined();
      expect(await store.previews.find(hero.id, 2)).toEqual(pictureOf(2));
    });

    test("has the latest version told as pictured once its own picture is kept, and not for one of an older version nor for a failure", async () => {
      const store = await withVersions(open);
      const pictured = async () => {
        const ids = [hero.id, pricing.id];
        const latest = await store.versions.latestOfEach(ids);
        return ids.map((id) => latest.get(id)?.pictured);
      };
      await store.previews.keep(hero.id, 1, picture);
      await store.previews.noteFailure(pricing.id, 1);
      expect(await pictured()).toEqual([true, false]);

      await publish(store, hero, 2, 6);
      expect(await pictured()).toEqual([false, false]);

      await store.previews.keep(hero.id, 2, picture);
      await store.previews.keep(pricing.id, 1, picture);
      expect(await pictured()).toEqual([true, true]);
    });

    test("stores nothing of a version that is not there, without failing", async () => {
      const store = await withVersions(open);
      await store.prototypes.delete(pricing.id, () => deletedAt);

      for (const [id, number] of [
        [hero.id, 2],
        [pricing.id, 1],
      ] as const) {
        await store.previews.keep(id, number, picture);
        await store.previews.noteFailure(id, number);
      }

      expect(await store.previews.missing(1)).toEqual([hero.id]);
    });

    test("lets a prototype go with its picture, and a space with those of its prototypes", async () => {
      const store = await withVersions(open);
      await store.previews.keep(hero.id, 1, picture);
      await store.previews.noteFailure(pricing.id, 1);

      expect(await store.prototypes.delete(hero.id, () => deletedAt)).toBe(
        true,
      );
      expect(await store.spaces.delete(landing.slug, () => deletedAt)).toBe(
        true,
      );

      expect(await store.previews.missing(TRIES)).toEqual([]);
    });

    test("lets a publication drop the version that has the picture", async () => {
      const store = await withVersions(open);
      await store.previews.keep(hero.id, 1, picture);

      expect(await publish(store, hero, 2, 6, 1)).toMatchObject({ ok: true });

      expect(await store.previews.missing(TRIES)).toEqual([
        hero.id,
        pricing.id,
      ]);
    });
  });
}
