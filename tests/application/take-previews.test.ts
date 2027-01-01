import { describe, expect, test } from "vitest";
import type {
  Camera,
  PrototypeFileStore,
  Shot,
} from "../../src/application/ports/driven.ts";
import type { Site } from "../../src/application/ports/site.ts";
import {
  CameraOutOfOrderError,
  takePreviews,
} from "../../src/application/take-previews.ts";
import { foundSpaceAccess } from "../../src/domain/access.ts";
import { LIMITS } from "../../src/domain/limits.ts";
import { parseManifest } from "../../src/domain/version.ts";
import { contentOf } from "../contracts/prototype-file-store.ts";
import {
  deletedAt,
  hero,
  landing,
  owner,
  pricing,
  prototypeOf,
  publishIn,
} from "../contracts/store.ts";
import { pictureOf } from "../picture.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const picture = pictureOf(1);
const taken: Shot = { kind: "taken", picture };
const refused: Shot = { kind: "failed", reason: "503" };
const bytes = new TextEncoder();
// How long after it began a run begins no shot, in milliseconds.
const RUN_TIME = 4 * 60 * 1000;
const styles = contentOf(bytes.encode("h1{}"));

type Store = ReturnType<typeof inMemoryStore>;

// Publishes a version of a prototype whose page says which, that day of
// March, with its files in the storage but those it is to lack.
async function publish(
  store: Store,
  { id: prototypeId }: typeof hero,
  number: number,
  { day = number, lacking = false } = {},
) {
  const text = bytes.encode(`${prototypeId} ${number}`);
  const page = contentOf(text);
  if (!lacking) store.upload(prototypeId, page, text);
  store.upload(prototypeId, styles, bytes.encode("h1{}"));
  const files = unwrap(
    parseManifest([
      { path: "index.html", ...page },
      { path: "css/site.css", ...styles },
      { path: "docs/index.html", ...styles },
    ]),
  );
  await publishIn(store, prototypeId, () => ({
    prototypeId,
    number,
    files,
    createdAt: new Date(Date.UTC(2026, 2, day)),
    client: undefined,
  }));
}

// What a page finds at a path of its site.
async function read(site: Site, path: string) {
  const served = await site(path);
  return served?.kind === "file"
    ? new Response(await served.content()).text()
    : served;
}

const isPublished = (page: string) =>
  [hero, pricing].some(({ id }) => page.startsWith(id));

// A camera that opens the entry page of each site it is shown, writes down
// what it says, and then does as it is told.
function cameraThat(does: (page: string) => Shot | Promise<Shot>) {
  const pages: string[] = [];
  const camera: Camera = {
    async shoot(site) {
      const page = String(await read(site, "").catch(() => "broken"));
      pages.push(page);
      return does(page);
    },
  };
  return { pages, camera };
}

function setup(prototypes = [hero, pricing]) {
  const store = inMemoryStore({
    spaces: [{ space: landing, access: foundSpaceAccess(owner) }],
    prototypes,
  });
  let elapsed = 1_000;
  const stopwatch = { elapsed: () => elapsed };
  return {
    store,
    pass(time: number) {
      elapsed += time;
    },
    run: (camera: Camera, files: Partial<PrototypeFileStore> = {}) =>
      takePreviews({
        ...store,
        files: { ...store.files, ...files },
        camera,
        stopwatch,
      }).execute(),
  };
}

describe("TakePreviews", () => {
  test("pictures the latest version of each prototype, the one published last first, and then finds nothing to do", async () => {
    const { store, run } = setup();
    await publish(store, hero, 1);
    await publish(store, hero, 2);
    await publish(store, pricing, 1, { day: 3 });
    const { pages, camera } = cameraThat(() => taken);

    const first = await run(camera);
    const second = await run(camera);

    expect(pages).toEqual([`${pricing.id} 1`, `${hero.id} 2`]);
    expect(first).toEqual({ taken: 2, failed: [], left: 0, failures: [] });
    expect(second).toEqual({ taken: 0, failed: [], left: 0, failures: [] });
    expect(store.pictures()).toEqual(
      new Map([
        [pricing.id, { number: 1, picture }],
        [hero.id, { number: 2, picture }],
      ]),
    );
  });

  test("shows the camera the site as its visitors get it", async () => {
    const { store, run } = setup();
    await publish(store, hero, 1);
    const found: unknown[] = [];

    await run({
      async shoot(site) {
        for (const path of ["css/site.css", "docs", "missing.js"]) {
          found.push(await read(site, path));
        }
        found.push(await site("css/site.css"));
        return taken;
      },
    });

    expect(found).toEqual([
      "h1{}",
      { kind: "redirect", to: "docs/" },
      undefined,
      expect.objectContaining({ contentType: "text/css; charset=utf-8" }),
    ]);
  });

  test("pictures again a prototype that gets a newer version, and the picture of the older one is not kept over it", async () => {
    const { store, run } = setup();
    await publish(store, hero, 1);
    // Published while the camera is at work on the one before.
    const { camera } = cameraThat(async (page) => {
      if (page.endsWith("1")) await publish(store, hero, 2);
      return taken;
    });

    expect(await run(camera)).toMatchObject({ taken: 1, left: 1 });
    expect(await run(camera)).toMatchObject({ taken: 1, left: 0 });
    expect(store.pictures().get(hero.id)?.number).toBe(2);
  });

  test("keeps nothing of a prototype deleted meanwhile, and goes on", async () => {
    const { store, run } = setup();
    await publish(store, hero, 1, { day: 3 });
    await publish(store, pricing, 1);
    const { pages, camera } = cameraThat(async () => {
      await store.prototypes.delete(hero.id, () => deletedAt);
      await store.prototypes.delete(pricing.id, () => deletedAt);
      return taken;
    });

    // The second is gone before its turn: nobody opens it.
    expect(await run(camera)).toMatchObject({ left: 0, failures: [] });
    expect(pages).toEqual([`${hero.id} 1`]);
    expect(store.pictures()).toEqual(new Map());
  });

  test("tells of a version that fails and goes on, tries it again at each run, then gives it up", async () => {
    const { store, run } = setup();
    await publish(store, hero, 1, { day: 3 });
    await publish(store, pricing, 1);
    const { pages, camera } = cameraThat((page) =>
      page.startsWith(hero.id) ? refused : taken,
    );
    const failed = [{ prototypeId: hero.id, number: 1, reason: "503" }];

    expect(await run(camera)).toEqual({
      taken: 1,
      failed,
      left: 1,
      failures: [],
    });
    for (let tries = 2; tries <= LIMITS.previewTries; tries += 1) {
      const left = tries === LIMITS.previewTries ? 0 : 1;
      expect(await run(camera)).toMatchObject({ taken: 0, failed, left });
    }
    expect(await run(camera)).toMatchObject({ failed: [], left: 0 });
    // And each time a page that is known to be good.
    expect(pages.filter((page) => page === `${hero.id} 1`)).toHaveLength(
      LIMITS.previewTries,
    );
    expect(pages).toHaveLength(2 * LIMITS.previewTries + 1);
    expect(store.pictures().has(hero.id)).toBe(false);
  });

  test("asks once in a run whether the camera is in order, however many versions fail", async () => {
    const { store, run } = setup();
    await publish(store, hero, 1);
    await publish(store, pricing, 1);
    const { pages, camera } = cameraThat((page) =>
      isPublished(page) ? refused : taken,
    );

    expect(await run(camera)).toMatchObject({
      failed: [{ prototypeId: hero.id }, { prototypeId: pricing.id }],
      failures: [],
    });
    expect(pages.filter((page) => !isPublished(page))).toHaveLength(1);
  });

  const OUT_OF_ORDER =
    "the camera cannot picture a page that is known to be good";
  test.each<[string, Shot, object]>([
    ["fails", refused, { message: `${OUT_OF_ORDER}: 503` }],
    [
      "does not answer",
      { kind: "lost", failure: "gone" },
      { message: `${OUT_OF_ORDER}: no-answer`, cause: "gone" },
    ],
  ])(
    "stops at a camera that fails a version and then %s on a page that is known to be good, run after run, with no version the worse for it",
    async (_, known, told) => {
      const { store, run } = setup();
      await publish(store, hero, 1);
      await publish(store, pricing, 1);
      const { pages, camera } = cameraThat((page) =>
        isPublished(page) ? refused : known,
      );

      for (let runs = 1; runs <= LIMITS.previewTries + 1; runs += 1) {
        const { failures, ...rest } = await run(camera);
        expect(rest).toEqual({ taken: 0, failed: [], left: 2 });
        expect(failures).toEqual([expect.any(CameraOutOfOrderError)]);
        expect(failures).toMatchObject([told]);
        expect(pages).toHaveLength(2 * runs);
      }
      // Set right, it pictures them all.
      expect(await run(cameraThat(() => taken).camera)).toMatchObject({
        taken: 2,
        left: 0,
      });
    },
  );

  test("stops at a camera that is missing, with no version the worse for it", async () => {
    const { store, run } = setup();
    await publish(store, hero, 1);
    await publish(store, pricing, 1);
    const missing = new Error("nobody there");
    let asked = 0;
    const camera: Camera = {
      async shoot() {
        asked += 1;
        throw missing;
      },
    };

    for (let runs = 1; runs <= LIMITS.previewTries + 1; runs += 1) {
      expect(await run(camera)).toEqual({
        taken: 0,
        failed: [],
        left: 2,
        failures: [missing],
      });
      expect(asked).toBe(runs);
    }
  });

  test("stops when it loses the camera, and counts it against the version: one that always brings the camera down does not keep it from the others for good", async () => {
    const { store, run } = setup();
    await publish(store, hero, 1, { day: 3 });
    await publish(store, pricing, 1);
    const failure = new Error("gone");
    const { pages, camera } = cameraThat((page) =>
      page.startsWith(hero.id) ? { kind: "lost", failure } : taken,
    );

    expect(await run(camera)).toEqual({
      taken: 0,
      failed: [{ prototypeId: hero.id, number: 1, reason: "no-answer" }],
      left: 2,
      failures: [failure],
    });
    expect(pages).toHaveLength(1);
    for (let tries = 2; tries <= LIMITS.previewTries; tries += 1) {
      await run(camera);
    }
    expect(await run(camera)).toMatchObject({ taken: 1, left: 0 });
  });

  const broken = new Error("storage gone");
  const half = () =>
    new ReadableStream<Uint8Array>({
      start: (controller) => controller.enqueue(bytes.encode("half a ")),
      pull: (controller) => controller.error(broken),
    });
  const reject = () => Promise.reject(broken);
  const shots = [
    ["a picture", taken],
    ["a failure", refused],
  ] as const;

  test.each([
    ...shots.map(([name, shot]) => [name, "give", shot, reject] as const),
    ...shots.map(
      ([name, shot]) =>
        [name, "give to its end", shot, () => Promise.resolve(half())] as const,
    ),
  ])(
    "neither keeps nor counts %s of a version with a file that the storage has and did not %s, tells why and goes on",
    async (_, __, shot, failing) => {
      const { store, run } = setup();
      await publish(store, hero, 1, { day: 3 });
      await publish(store, pricing, 1);
      const { pages, camera } = cameraThat((page) =>
        page === "broken" ? shot : taken,
      );
      const read: PrototypeFileStore["read"] = (id, file) =>
        id === hero.id ? failing() : store.files.read(id, file);

      for (let runs = 1; runs <= LIMITS.previewTries + 1; runs += 1) {
        expect(await run(camera, { read })).toEqual({
          taken: runs === 1 ? 1 : 0,
          failed: [],
          left: 1,
          failures: [broken],
        });
      }
      expect([...store.pictures().keys()]).toEqual([pricing.id]);
      // And the camera is not suspected.
      expect(pages).toHaveLength(LIMITS.previewTries + 2);
    },
  );

  test("tells what the storage failed with first, when it then fails to say what it has", async () => {
    const { store, run } = setup();
    await publish(store, hero, 1, { lacking: true });
    const { camera } = cameraThat(() => refused);

    expect(
      await run(camera, {
        read: reject,
        missing: () => Promise.reject(new Error("still gone")),
      }),
    ).toEqual({ taken: 0, failed: [], left: 1, failures: [broken] });
  });

  test.each(shots)(
    "does not keep %s of a version with a file that the storage has not, and counts it against the version, which gives its place up in the end",
    async (_, shot) => {
      const { store, run } = setup();
      await publish(store, hero, 1, { lacking: true });
      const { pages, camera } = cameraThat(() => shot);

      for (let tries = 1; tries <= LIMITS.previewTries; tries += 1) {
        expect(await run(camera)).toEqual({
          taken: 0,
          failed: [{ prototypeId: hero.id, number: 1, reason: "file-missing" }],
          left: tries === LIMITS.previewTries ? 0 : 1,
          failures: [],
        });
      }
      await run(camera);
      expect(pages).toEqual(
        Array.from({ length: LIMITS.previewTries }, () => "broken"),
      );
      expect(store.pictures()).toEqual(new Map());
    },
  );

  test("takes a file that the camera lets go of before its end for one that it was given, and lets go of it too", async () => {
    const { store, run } = setup();
    await publish(store, hero, 1);
    const released: unknown[] = [];
    const endless = () =>
      new ReadableStream<Uint8Array>({
        pull: (controller) => controller.enqueue(bytes.encode("more ")),
        cancel: (reason) => void released.push(reason),
      });
    const camera: Camera = {
      async shoot(site) {
        const served = await site("");
        if (served?.kind !== "file") throw new Error("no page");
        const reader = (await served.content()).getReader();
        await reader.read();
        await reader.cancel("enough");
        return taken;
      },
    };

    expect(await run(camera, { read: async () => endless() })).toMatchObject({
      taken: 1,
      failures: [],
    });
    expect(released).toEqual(["enough"]);
  });

  test("tries so many prototypes at a run, and tells how many are left", async () => {
    const many = Array.from({ length: LIMITS.previewsPerRun + 2 }, (_, k) =>
      prototypeOf(`p${String(k).padStart(11, "0")}`, landing),
    );
    const { store, run } = setup(many);
    for (const prototype of many) await publish(store, prototype, 1);
    const { camera } = cameraThat(() => taken);

    expect(await run(camera)).toMatchObject({
      taken: LIMITS.previewsPerRun,
      left: 2,
    });
    expect(await run(camera)).toMatchObject({ taken: 2, left: 0 });
  });

  test("begins no shot once its time is over", async () => {
    const { store, run, pass } = setup();
    await publish(store, hero, 1);
    await publish(store, pricing, 1);

    const over = cameraThat(() => {
      pass(RUN_TIME);
      return taken;
    });
    expect(await run(over.camera)).toMatchObject({ taken: 1, left: 1 });

    await publish(store, hero, 2);
    const just = cameraThat(() => {
      pass(RUN_TIME - 1);
      return taken;
    });
    expect(await run(just.camera)).toMatchObject({ taken: 2, left: 0 });
  });
});
