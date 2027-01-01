import { describe, expect, test, vi } from "vitest";
import type {
  Clock,
  PrototypeFileStore,
} from "../../src/application/ports/driven.ts";
import type { PublishVersion } from "../../src/application/ports/driving.ts";
import { publishTexts } from "../../src/application/publish-texts.ts";
import { publishVersion } from "../../src/application/publish-version.ts";
import { foundSpaceAccess } from "../../src/domain/access.ts";
import { hero, landing, owner, viewer } from "../contracts/store.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const now = new Date("2026-03-01T00:00:00Z");
const page = { path: "index.html", text: "<h1>Héro</h1>" };
const style = { path: "css/site.css", text: "h1 { color: teal }" };

const removing = { ok: false, error: "removal-under-way" };
const filesMissing = { ok: false, error: "files-missing" };

// What the files of a site are published with, but for what is given, and
// how long it waited, each time in turn.
function setup(
  overrides: {
    readonly send?: PrototypeFileStore["send"];
    readonly publish?: (real: PublishVersion) => PublishVersion;
    // What happens while it waits.
    readonly meanwhile?: () => Promise<unknown>;
    readonly clock?: Clock;
    readonly publicLinks?: boolean;
  } = {},
) {
  const store = inMemoryStore({
    spaces: [{ space: landing, access: foundSpaceAccess(owner) }],
    prototypes: [hero],
  });
  const deps = { ...store, clock: { now: () => now } };
  const real = publishVersion(deps);
  const waited: number[] = [];
  const sent: number[] = [];
  const useCase = publishTexts({
    ...deps,
    publicLinks: overrides.publicLinks ?? true,
    clock: overrides.clock ?? deps.clock,
    publishVersion: overrides.publish?.(real) ?? real,
    files: {
      ...store.files,
      async send(prototypeId, uploads, from) {
        sent.push(uploads.length);
        const send = overrides.send ?? store.files.send;
        await send(prototypeId, uploads, from);
      },
    },
    async wait(milliseconds) {
      waited.push(milliseconds);
      await overrides.meanwhile?.();
    },
  });
  return {
    store,
    waited,
    sent,
    publish: (files = [page, style], actor = owner) =>
      useCase.execute({ actor, prototypeId: hero.id, files }),
    latest: () => store.versions.latest(hero.id),
  };
}

describe("PublishTexts", () => {
  test("publishes files whose bytes are their text in UTF-8", async () => {
    const { store, publish, latest, waited } = setup();

    const { version: published } = unwrap(await publish());

    expect(published).toMatchObject({ number: 1, createdAt: now });
    expect(await latest()).toEqual(published);
    const read = await Promise.all(
      [...published.files].map(async ([path, content]) => ({
        path: String(path),
        text: await new Response(
          await store.files.read(hero.id, content),
        ).text(),
      })),
    );
    expect(read).toEqual([page, style]);
    expect(waited).toEqual([]);
  });

  test("sends a content that several files share once, and none that the storage has", async () => {
    const { publish, sent } = setup();

    await publish([page, { ...page, path: "copy.html" }]);
    const next = unwrap(await publish([page, style]));

    expect(next.version.number).toBe(2);
    expect(sent).toEqual([1, 1]);
  });

  test("counts the time that what it sends has to arrive from the instant of the claim, each time it goes through it", async () => {
    let read = 0;
    const claims: Date[] = [];
    const sends: Date[] = [];
    const { store, publish } = setup({
      clock: { now: () => new Date(now.getTime() + 1000 * read++) },
      async send(_, uploads, from) {
        expect(uploads).toHaveLength(2);
        sends.push(from);
      },
    });
    const { claim } = store.versions;
    vi.spyOn(store.versions, "claim").mockImplementation((id, hashes, from) => {
      claims.push(from);
      return claim(id, hashes, from);
    });

    await publish();

    expect(sends).toHaveLength(3);
    expect(sends).toEqual(claims);
    expect(new Set(sends.map(Number)).size).toBe(3);
  });

  test.each([
    ["is", true, true],
    ["would be, were public links not switched off,", false, false],
  ])(
    "tells whether what it published %s seen by anyone who has the address, as of its end",
    async (_, publicLinks, seen) => {
      const since = { kind: "anyone", since: now } as const;
      const { store, publish } = setup({
        publicLinks,
        // Its owner makes it public while it is published.
        publish: (real) => ({
          async execute(command) {
            await store.prototypes.open(hero.id, owner, since);
            return real.execute(command);
          },
        }),
      });

      expect(unwrap(await publish()).public).toBe(seen);

      const quiet = setup({ publicLinks });
      expect(unwrap(await quiet.publish()).public).toBe(false);
    },
  );

  test("tells of a prototype deleted right after the publication that nobody sees it", async () => {
    const { store, publish } = setup({
      publish: (real) => ({
        async execute(command) {
          const published = await real.execute(command);
          await store.prototypes.delete(hero.id, () => now);
          return published;
        },
      }),
    });

    expect(unwrap(await publish()).public).toBe(false);
  });

  test("makes one version of the same files published twice", async () => {
    const { publish } = setup();
    const first = unwrap(await publish());

    expect(unwrap(await publish())).toEqual(first);
  });

  test.each([
    ["files that make no version", [style], owner, "missing-entry-page"],
    ["who does not own the space", [page], viewer, "prototype-not-found"],
  ])(
    "refuses %s at once, and sends nothing",
    async (_, files, actor, error) => {
      const { publish, latest, waited, sent } = setup();

      expect(await publish(files, actor)).toEqual({ ok: false, error });
      expect(await latest()).toBeUndefined();
      expect(sent).toEqual([]);
      expect(waited).toEqual([]);
    },
  );

  test("publishes nothing when the storage takes a part of the contents, and everything once asked again", async () => {
    let failing = true;
    const { store, publish, latest } = setup({
      async send(id, uploads, from) {
        await store.files.send(
          id,
          failing ? uploads.slice(0, 1) : uploads,
          from,
        );
        if (failing) throw new Error("storage");
      },
    });

    await expect(publish()).rejects.toThrow("storage");
    expect(await latest()).toBeUndefined();

    failing = false;
    expect(unwrap(await publish()).version.number).toBe(1);
  });

  test("never publishes without a content that the storage lost, and tells so", async () => {
    const { publish, latest, waited } = setup({ send: async () => {} });

    expect(await publish()).toEqual(filesMissing);
    expect(await latest()).toBeUndefined();
    expect(waited).toHaveLength(2);
  });

  // Leaves the contents of the site in the storage, used by no version, and
  // has a sweep begin to remove them that ends when told.
  async function sweeping(store: ReturnType<typeof setup>["store"]) {
    const { promise, resolve } = Promise.withResolvers<void>();
    const begun = Promise.withResolvers<void>();
    const swept = store.versions.sweep(
      { claimedBy: now, sendTime: 60_000, removalTime: 60_000 },
      async () => async (prototypeId, hashes, held) => {
        begun.resolve();
        await promise;
        await store.files.remove(prototypeId, hashes, held);
      },
    );
    await begun.promise;
    return async () => {
      resolve();
      await swept;
    };
  }

  // Prepares the site, and publishes none of it.
  const left = (store: ReturnType<typeof setup>["store"]) =>
    expect(
      publishTexts({
        ...store,
        clock: { now: () => now },
        publishVersion: { execute: () => Promise.reject(new Error("lost")) },
        wait: async () => {},
      }).execute({ actor: owner, prototypeId: hero.id, files: [page, style] }),
    ).rejects.toThrow("lost");

  test("waits for a removal of its contents to be over, then sends them anew", async () => {
    let end = async () => {};
    const { store, publish, waited, sent } = setup({ meanwhile: () => end() });
    await left(store);
    end = await sweeping(store);

    const { version: published } = unwrap(await publish());

    expect(published.number).toBe(1);
    expect(waited).toHaveLength(1);
    expect(sent).toEqual([2]);
    expect(
      await store.files.missing(hero.id, [...published.files.values()]),
    ).toEqual([]);
  });

  test("gives up on a removal that lasts, after seconds, with nothing published", async () => {
    const { store, publish, latest, waited } = setup();
    await left(store);
    const end = await sweeping(store);

    expect(await publish()).toEqual(removing);

    expect(await latest()).toBeUndefined();
    const all = waited.reduce((sum, each) => sum + each, 0);
    expect(all).toBeGreaterThanOrEqual(1000);
    expect(all).toBeLessThanOrEqual(10_000);
    await end();
  });

  test("prepares again when a sweep removed what it found while it published", async () => {
    let swept = false;
    const { store, publish, sent, waited } = setup({
      publish: (real) => ({
        async execute(command) {
          if (!swept) {
            swept = true;
            await store.files.removeAll(hero.id);
          }
          return real.execute(command);
        },
      }),
    });

    expect(unwrap(await publish()).version.number).toBe(1);
    expect(sent).toEqual([2, 2]);
    expect(waited).toHaveLength(1);
  });
});
