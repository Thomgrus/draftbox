import { describe, expect, test } from "vitest";
import { prepareVersion } from "../../src/application/prepare-version.ts";
import { publishVersion } from "../../src/application/publish-version.ts";
import { sweep } from "../../src/application/sweep.ts";
import { viewPrototype } from "../../src/application/view-prototype.ts";
import { foundSpaceAccess } from "../../src/domain/access.ts";
import { LIMITS } from "../../src/domain/limits.ts";
import { contentsOf, parseManifest } from "../../src/domain/version.ts";
import { hero, landing, owner } from "../contracts/store.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const page = { path: "index.html", hash: "a".repeat(64), size: 120 };
const style = { path: "css/site.css", hash: "b".repeat(64), size: 40 };
const script = { path: "site.js", hash: "c".repeat(64), size: 7 };
const start = new Date("2026-03-01T00:00:00Z");
// A stopwatch that no time goes by on.
const stopwatch = { elapsed: () => 0 };
// How long after a content was last claimed the sweep looks at it.
const WAIT = LIMITS.uploadTime + LIMITS.sweepMargin;

function content({ hash, size }: typeof page) {
  return { hash, size };
}

// The use cases on one store, at an instant that the test moves.
function setup() {
  const store = inMemoryStore({
    spaces: [{ space: landing, access: foundSpaceAccess(owner) }],
    prototypes: [hero],
  });
  let now = start;
  const clock = { now: () => now };
  const command = (files: readonly (typeof page)[]) => ({
    actor: owner,
    prototypeId: hero.id,
    files,
  });
  const prepare = prepareVersion({ ...store, clock });
  const publish = publishVersion({ ...store, clock });
  const view = viewPrototype(store);
  // Whether the storage holds the content of each file.
  const held = async (...files: readonly (typeof page)[]) => {
    const manifest = parseManifest(
      files.map((file, index) => ({
        ...file,
        path: index === 0 ? "index.html" : file.hash,
      })),
    );
    const contents = contentsOf(unwrap(manifest));
    const missing = await store.files.missing(hero.id, contents);
    return contents.map((each) => !missing.includes(each));
  };
  async function publishUploaded(files: readonly (typeof page)[]) {
    for (const file of files) store.upload(hero.id, content(file));
    return unwrap(await publish.execute(command(files)));
  }
  return {
    store,
    held,
    publishUploaded,
    at(instant: Date) {
      now = instant;
    },
    prepare: (...files: readonly (typeof page)[]) =>
      prepare.execute(command(files)),
    publish: (...files: readonly (typeof page)[]) =>
      publish.execute(command(files)),
    sweep: () => sweep({ ...store, clock, stopwatch }).execute(),
    versions: async () =>
      unwrap(
        await view.execute({ actor: owner, prototypeId: hero.id }),
      ).versions.map(({ number }) => number),
    // As many versions as a prototype keeps, each with a page of its own
    // beside the files given.
    async fill(...beside: readonly (typeof page)[]) {
      for (let made = 1; made <= LIMITS.versionsPerPrototype; made += 1) {
        const own = { ...page, hash: made.toString(16).padStart(64, "0") };
        await publishUploaded([own, ...beside]);
      }
    },
  };
}

const after = (instant: Date, milliseconds: number) =>
  new Date(instant.getTime() + milliseconds);

describe("the versions a prototype keeps", () => {
  test("are its latest ones, as many as the limits say: the publication past them drops the oldest", async () => {
    const { publishUploaded, fill, versions } = setup();
    await publishUploaded([page]);

    await fill();
    const numbers = await versions();

    expect(numbers).toHaveLength(LIMITS.versionsPerPrototype);
    expect(numbers.at(0)).toBe(LIMITS.versionsPerPrototype + 1);
    expect(numbers.at(-1)).toBe(2);
  });

  test("lose the contents of the version dropped that none of them uses, once no upload can still add them", async () => {
    const { publishUploaded, fill, at, sweep, held } = setup();
    await publishUploaded([page, style, script]);
    const dropped = after(start, 60_000);
    at(dropped);
    await fill(style);

    at(after(dropped, WAIT - 1));
    const early = await sweep();
    const before = await held(page, style, script);
    at(after(dropped, WAIT));
    const due = await sweep();

    expect(early).toEqual({ prototypes: 0, contents: 0, failures: [] });
    expect(before).toEqual([true, true, true]);
    expect(due).toEqual({ prototypes: 0, contents: 2, failures: [] });
    expect(await held(page, style, script)).toEqual([false, true, false]);
  });

  test("take anew a content that was removed, uploaded again", async () => {
    const { publishUploaded, fill, at, sweep, prepare, publish, store } =
      setup();
    await publishUploaded([page]);
    await fill();
    at(after(start, WAIT));
    await sweep();

    const refused = await publish(page);
    const prepared = unwrap(await prepare(page));
    store.upload(hero.id, content(page));
    const published = unwrap(await publish(page));

    expect(refused).toEqual({ ok: false, error: "files-missing" });
    expect(prepared.map((upload) => upload.content)).toEqual([content(page)]);
    expect(published.number).toBe(LIMITS.versionsPerPrototype + 2);
  });
});

describe("a content that a prepared version names", () => {
  test("is removed once its targets stopped working, when no version came to use it", async () => {
    const { prepare, store, at, sweep, held } = setup();
    await prepare(page, style);
    store.upload(hero.id, content(page));

    at(after(start, WAIT - 1));
    const early = await sweep();
    const before = await held(page);
    at(after(start, WAIT));
    const due = await sweep();

    expect(early).toEqual({ prototypes: 0, contents: 0, failures: [] });
    expect(before).toEqual([true]);
    // The style was never uploaded: removing it is asked all the same.
    expect(due).toEqual({ prototypes: 0, contents: 2, failures: [] });
    expect(await held(page)).toEqual([false]);
  });

  test("stays once a version uses it", async () => {
    const { prepare, publishUploaded, at, sweep, held } = setup();
    await prepare(page);
    await publishUploaded([page]);

    at(after(start, WAIT));
    const swept = await sweep();

    expect(swept).toEqual({ prototypes: 0, contents: 0, failures: [] });
    expect(await held(page)).toEqual([true]);
  });

  test("stays for the time its targets work when the storage already had it, though the version that had it was dropped long before", async () => {
    const { publishUploaded, fill, prepare, publish, store, at, sweep, held } =
      setup();
    await publishUploaded([page, style]);
    await fill();
    const prepared = after(start, WAIT - 1);
    at(prepared);

    const uploads = unwrap(await prepare(page, script));
    at(after(start, WAIT));
    const swept = await sweep();
    const kept = await held(page, style);
    store.upload(hero.id, content(script));
    const published = await publish(page, script);
    at(after(prepared, WAIT));
    const later = await sweep();

    expect(uploads.map((upload) => upload.content)).toEqual([content(script)]);
    expect(swept).toEqual({ prototypes: 0, contents: 1, failures: [] });
    expect(kept).toEqual([true, false]);
    expect(published).toMatchObject({ ok: true });
    expect(later).toEqual({ prototypes: 0, contents: 0, failures: [] });
    expect(await held(page, script)).toEqual([true, true]);
  });

  test("is claimed before the storage is asked for it: a sweep that comes between leaves it", async () => {
    const { publishUploaded, fill, at, held, store } = setup();
    await publishUploaded([page]);
    await fill();
    at(after(start, WAIT));
    const clock = { now: () => after(start, WAIT) };
    const prepare = prepareVersion({
      ...store,
      files: {
        ...store.files,
        async missing(...asked) {
          await sweep({ ...store, clock, stopwatch }).execute();
          return store.files.missing(...asked);
        },
      },
      clock,
    });

    const uploads = await prepare.execute({
      actor: owner,
      prototypeId: hero.id,
      files: [page],
    });

    expect(uploads).toEqual({ ok: true, value: [] });
    expect(await held(page)).toEqual([true]);
  });
});

describe("a content that the sweep is removing", () => {
  test("is not prepared until the storage has removed it, and is asked for after", async () => {
    const { store, prepare, at } = setup();
    await prepare(page);
    store.upload(hero.id, content(page));
    at(after(start, WAIT));
    const clock = { now: () => after(start, WAIT) };
    const failing = sweep({
      ...store,
      files: {
        ...store.files,
        remove: () => Promise.reject(new Error("storage is down")),
      },
      clock,
      stopwatch,
    });
    await failing.execute();

    const refused = await prepare(page, style);
    store.age(LIMITS.removalTime);
    await sweep({ ...store, clock, stopwatch }).execute();
    const prepared = unwrap(await prepare(page, style));

    expect(refused).toEqual({ ok: false, error: "removal-under-way" });
    expect(prepared.map((upload) => upload.content)).toEqual([
      content(page),
      content(style),
    ]);
  });

  test("ends a publication that looked at the storage before the removal was over: it is refused, and passes when sent again", async () => {
    const { store, prepare, publishUploaded, at } = setup();
    await publishUploaded([page]);
    // A content that the sweep is due to remove, beside the version.
    await prepare(page, style);
    at(after(start, WAIT));
    const clock = { now: () => after(start, WAIT) };
    let swept = false;
    const publish = publishVersion({
      ...store,
      files: {
        ...store.files,
        async missing(...asked) {
          const missing = await store.files.missing(...asked);
          if (!swept) await sweep({ ...store, clock, stopwatch }).execute();
          swept = true;
          return missing;
        },
      },
      clock,
    });
    store.upload(hero.id, content(script));
    const command = { actor: owner, prototypeId: hero.id, files: [script] };
    const entry = { ...command, files: [{ ...script, path: "index.html" }] };

    const refused = await publish.execute(entry);
    const again = await publish.execute(entry);

    expect(refused).toEqual({ ok: false, error: "files-missing" });
    expect(again).toMatchObject({ ok: true, value: { number: 2 } });
  });
});
