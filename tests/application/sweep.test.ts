import { describe, expect, test } from "vitest";
import { sweep } from "../../src/application/sweep.ts";
import { foundSpaceAccess } from "../../src/domain/access.ts";
import { parseEmail } from "../../src/domain/email.ts";
import { LIMITS } from "../../src/domain/limits.ts";
import { parsePassChallenge, parsePassId } from "../../src/domain/pass.ts";
import {
  type Prototype,
  parsePrototypeId,
  parsePrototypeLabel,
} from "../../src/domain/prototype.ts";
import { parseSessionId } from "../../src/domain/session.ts";
import {
  parseSpaceName,
  parseSpaceSlug,
  type Space,
} from "../../src/domain/space.ts";
import { parseManifest } from "../../src/domain/version.ts";
import { contentOf } from "../contracts/prototype-file-store.ts";
import { publishIn } from "../contracts/store.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const owner = unwrap(parseEmail("owner@example.com"));
const landing: Space = {
  slug: unwrap(parseSpaceSlug("k3x9q2m7a1b4")),
  name: unwrap(parseSpaceName("Landing pages")),
  createdAt: new Date("2026-01-01T00:00:00Z"),
};

function prototypeOf(id: string): Prototype {
  return {
    id: unwrap(parsePrototypeId(id)),
    spaceId: landing.slug,
    label: unwrap(parsePrototypeLabel("Hero v2")),
    createdAt: new Date("2026-01-02T00:00:00Z"),
  };
}

const hero = prototypeOf("p1aaaaaaaaaa");
const pricing = prototypeOf("p2aaaaaaaaaa");
const kept = prototypeOf("p3aaaaaaaaaa");
const page = contentOf(new TextEncoder().encode("<h1>Hero</h1>"));
const now = new Date("2026-03-01T12:00:00Z");
const ago = (milliseconds: number) => new Date(now.getTime() - milliseconds);
// How long after its deletion the files of a prototype are removed.
const WAIT = LIMITS.uploadTime + LIMITS.sweepMargin;
const always = () => true;
const sessionId = (letter: string) => unwrap(parseSessionId(letter.repeat(64)));

function setup() {
  const store = inMemoryStore({
    spaces: [{ space: landing, access: foundSpaceAccess(owner) }],
    prototypes: [hero, pricing, kept],
  });
  for (const prototype of [hero, pricing, kept]) {
    store.upload(prototype.id, page);
  }
  const useCase = sweep({ ...store, clock: { now: () => now } });
  return { store, useCase };
}

describe("Sweep", () => {
  test("removes the files of the prototypes deleted long enough ago, and frees their ids", async () => {
    const { store, useCase } = setup();
    await store.prototypes.delete(hero.id, () => ago(WAIT));
    await store.prototypes.delete(pricing.id, () => ago(WAIT - 1));

    const swept = await useCase.execute();

    expect(swept).toEqual({ prototypes: 1, contents: 0, failures: [] });
    expect(await store.files.missing(hero.id, [page])).toEqual([page]);
    expect(await store.files.missing(pricing.id, [page])).toEqual([]);
    expect(await store.files.missing(kept.id, [page])).toEqual([]);
    expect(await store.prototypes.insert(hero, always)).toEqual({
      ok: true,
      value: undefined,
    });
    expect(await store.prototypes.insert(pricing, always)).toEqual({
      ok: false,
      error: "prototype-id-taken",
    });
  });

  test("keeps a deletion whose files the storage did not remove, goes on with the rest and tells what failed", async () => {
    const { store } = setup();
    await store.prototypes.delete(hero.id, () => ago(WAIT + 1));
    await store.prototypes.delete(pricing.id, () => ago(WAIT));
    await store.versions.claim(kept.id, [page.hash], ago(WAIT));
    const failure = new Error("storage is down");
    const useCase = sweep({
      ...store,
      files: {
        ...store.files,
        async removeAll(id) {
          if (id === hero.id) throw failure;
          await store.files.removeAll(id);
        },
      },
      clock: { now: () => now },
    });

    const swept = await useCase.execute();

    expect(swept).toEqual({ prototypes: 1, contents: 1, failures: [failure] });
    expect(await store.files.missing(hero.id, [page])).toEqual([]);
    expect(await store.files.missing(pricing.id, [page])).toEqual([page]);
    expect(await store.files.missing(kept.id, [page])).toEqual([page]);
    expect(await store.prototypes.insert(hero, always)).toEqual({
      ok: false,
      error: "prototype-id-taken",
    });
    // The failure does not heal: the next run tells it again.
    expect(await useCase.execute()).toEqual({
      prototypes: 0,
      contents: 0,
      failures: [failure],
    });
  });

  test("removes the contents claimed long enough ago that no version uses, and keeps the others", async () => {
    const { store, useCase } = setup();
    const old = contentOf(new TextEncoder().encode("old"));
    const recent = contentOf(new TextEncoder().encode("recent"));
    const used = contentOf(new TextEncoder().encode("used"));
    for (const content of [old, recent, used]) {
      store.upload(hero.id, content);
    }
    store.upload(pricing.id, old);
    await store.versions.claim(hero.id, [old.hash, used.hash], ago(WAIT));
    await store.versions.claim(hero.id, [recent.hash], ago(WAIT - 1));
    await publishIn(store, hero.id, () => ({
      prototypeId: hero.id,
      number: 1,
      files: unwrap(parseManifest([{ path: "index.html", ...used }])),
      createdAt: now,
    }));

    const swept = await useCase.execute();

    expect(swept).toEqual({ prototypes: 0, contents: 1, failures: [] });
    expect(
      await store.files.missing(hero.id, [old, recent, used, page]),
    ).toEqual([old]);
    expect(await store.files.missing(pricing.id, [old])).toEqual([]);
  });

  test("keeps a content the storage did not remove, goes on with the other prototypes and tells what failed", async () => {
    const { store, useCase } = setup();
    await store.versions.claim(hero.id, [page.hash], ago(WAIT));
    await store.versions.claim(pricing.id, [page.hash], ago(WAIT));
    await store.prototypes.delete(kept.id, () => ago(WAIT));
    const failure = new Error("storage is down");
    const failing = sweep({
      ...store,
      files: {
        ...store.files,
        async remove(id, hashes, maySend) {
          if (id === hero.id) throw failure;
          await store.files.remove(id, hashes, maySend);
        },
      },
      clock: { now: () => now },
    });

    const swept = await failing.execute();
    const again = await failing.execute();

    expect(swept).toEqual({ prototypes: 1, contents: 1, failures: [failure] });
    // Left as being removed, for a sweep to take over.
    expect(again).toEqual({ prototypes: 0, contents: 0, failures: [] });
    expect(await store.files.missing(hero.id, [page])).toEqual([]);
    expect(await store.files.missing(pricing.id, [page])).toEqual([page]);
    expect(await useCase.execute()).toEqual({
      prototypes: 0,
      contents: 0,
      failures: [],
    });
  });

  test("counts the removal time of a content from when it began removing it, not from when it started: another sweep then takes nothing over", async () => {
    const { store } = setup();
    await store.prototypes.delete(kept.id, () => ago(WAIT));
    await store.versions.claim(hero.id, [page.hash], ago(WAIT));
    let elapsed = 0;
    const clock = { now: () => new Date(now.getTime() + elapsed) };
    const handed: unknown[] = [];
    const other = sweep({
      ...store,
      files: {
        ...store.files,
        remove: async (id) => void handed.push(["other", id]),
      },
      clock,
    });
    const slow = sweep({
      ...store,
      files: {
        ...store.files,
        // What comes before the contents lasts longer than a removal may.
        async removeAll() {
          elapsed += LIMITS.removalTime + 1;
        },
        async remove(id) {
          handed.push(["slow", id]);
          await other.execute();
        },
      },
      clock,
    });

    const swept = await slow.execute();

    expect(swept).toEqual({ prototypes: 1, contents: 1, failures: [] });
    expect(handed).toEqual([["slow", hero.id]]);
  });

  test("lets the storage be asked to remove a content until the send time is over, counted from when it began removing it", async () => {
    const { store } = setup();
    await store.prototypes.delete(kept.id, () => ago(WAIT));
    await store.versions.claim(hero.id, [page.hash], ago(WAIT));
    let elapsed = 0;
    const clock = { now: () => new Date(now.getTime() + elapsed) };
    const could: unknown[] = [];
    const useCase = sweep({
      ...store,
      files: {
        ...store.files,
        async removeAll() {
          elapsed += 1000;
        },
        async remove(_, __, maySend) {
          elapsed += LIMITS.removalSendTime - 1;
          could.push(maySend());
          elapsed += 1;
          could.push(maySend());
        },
      },
      clock,
    });

    await useCase.execute();

    expect(could).toEqual([true, false]);
  });

  test("takes over the contents a sweep was removing once its removal time is over, and no sooner", async () => {
    const { store } = setup();
    await store.versions.claim(hero.id, [page.hash], ago(WAIT));
    const failure = new Error("storage is down");
    const at = (instant: Date, files = store.files) =>
      sweep({ ...store, files, clock: { now: () => instant } }).execute();
    await at(now, {
      ...store.files,
      remove: async () => {
        throw failure;
      },
    });
    const after = (milliseconds: number) =>
      new Date(now.getTime() + milliseconds);

    const early = await at(after(LIMITS.removalTime - 1));
    const held = await store.files.missing(hero.id, [page]);
    const due = await at(after(LIMITS.removalTime));

    expect(early).toEqual({ prototypes: 0, contents: 0, failures: [] });
    expect(held).toEqual([]);
    expect(due).toEqual({ prototypes: 0, contents: 1, failures: [] });
    expect(await store.files.missing(hero.id, [page])).toEqual([page]);
  });

  test("removes the sessions that are over and keeps the others", async () => {
    const { store, useCase } = setup();
    const old = sessionId("a");
    const idle = sessionId("b");
    const live = sessionId("c");
    const recent = ago(LIMITS.sessionIdleTime - 1);
    await store.sessions.insert(old, {
      email: owner,
      openedAt: ago(LIMITS.sessionAge),
      lastSeenAt: recent,
    });
    await store.sessions.insert(idle, {
      email: owner,
      openedAt: recent,
      lastSeenAt: ago(LIMITS.sessionIdleTime),
    });
    await store.sessions.insert(live, {
      email: owner,
      openedAt: ago(LIMITS.sessionAge - 1),
      lastSeenAt: recent,
    });

    await useCase.execute();

    expect(await store.sessions.find(old)).toBeUndefined();
    expect(await store.sessions.find(idle)).toBeUndefined();
    expect(await store.sessions.find(live)).toBeDefined();
  });

  test("removes the passes that expired and keeps the others", async () => {
    const { store, useCase } = setup();
    const visit = sessionId("a");
    await store.sessions.insert(visit, {
      email: owner,
      openedAt: now,
      lastSeenAt: now,
    });
    const expired = unwrap(parsePassId("b".repeat(64)));
    const fresh = unwrap(parsePassId("c".repeat(64)));
    const pass = {
      sessionId: visit,
      prototypeId: hero.id,
      challenge: unwrap(parsePassChallenge("d".repeat(64))),
    };
    await store.passes.insert(expired, {
      ...pass,
      issuedAt: ago(LIMITS.passTime),
    });
    await store.passes.insert(fresh, {
      ...pass,
      issuedAt: ago(LIMITS.passTime - 1),
    });

    await useCase.execute();

    expect(await store.passes.take(expired)).toBeUndefined();
    expect(await store.passes.take(fresh)).toBeDefined();
  });
});
