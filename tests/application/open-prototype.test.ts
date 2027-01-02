import { describe, expect, test } from "vitest";
import { canViewPrototype } from "../../src/application/can-view-prototype.ts";
import { listSpaces } from "../../src/application/list-spaces.ts";
import { listSpacesSharedWithMe } from "../../src/application/list-spaces-shared-with-me.ts";
import {
  makePrivate,
  makePublic,
} from "../../src/application/open-prototype.ts";
import { showPreview } from "../../src/application/show-preview.ts";
import { viewPrototype } from "../../src/application/view-prototype.ts";
import { viewSpace } from "../../src/application/view-space.ts";
import { foundSpaceAccess, grant } from "../../src/domain/access.ts";
import { parseEmail } from "../../src/domain/email.ts";
import { parsePrototypeId } from "../../src/domain/prototype.ts";
import { versionAfter } from "../../src/domain/version.ts";
import {
  files,
  hero,
  landing,
  owner,
  pricing,
  publishIn,
  viewer,
} from "../contracts/store.ts";
import { pictureOf } from "../picture.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const FIRST = new Date("2026-03-01T00:00:00Z");
const stranger = unwrap(parseEmail("stranger@example.com"));
const missing = unwrap(parsePrototypeId("p9aaaaaaaaaa"));
const notFound = { ok: false, error: "prototype-not-found" };
const done = { ok: true, value: undefined };

function setup({ publicLinks = true } = {}) {
  let now = FIRST;
  const store = inMemoryStore({
    spaces: [
      {
        space: landing,
        access: unwrap(
          grant(foundSpaceAccess(owner), owner, viewer, { scope: "space" }),
        ),
      },
    ],
    prototypes: [hero, pricing],
  });
  const deps = { ...store, publicLinks, clock: { now: () => now } };
  return {
    store,
    later() {
      now = new Date(now.getTime() + 1000);
    },
    open: (actor = owner, prototypeId = hero.id) =>
      makePublic(deps).execute({ actor, prototypeId }),
    close: (actor = owner, prototypeId = hero.id) =>
      makePrivate(deps).execute({ actor, prototypeId }),
    opensTo: async () => (await store.prototypes.findById(hero.id))?.openTo,
  };
}

describe("making a prototype public, and private again", () => {
  test("opens it alone to anyone since that instant, which asking again leaves as it is", async () => {
    const { store, open, later, opensTo } = setup();

    expect(await open()).toEqual(done);
    later();
    expect(await open()).toEqual(done);

    expect(await opensTo()).toEqual({ kind: "anyone", since: FIRST });
    expect(await store.prototypes.findById(pricing.id)).toEqual(pricing);
  });

  test("takes it back, and opens it again since the new instant", async () => {
    const { open, close, later, opensTo } = setup();
    await open();

    expect(await close()).toEqual(done);
    expect(await opensTo()).toEqual({ kind: "invited" });
    expect(await close()).toEqual(done);

    later();
    await open();
    expect(await opensTo()).toEqual({
      kind: "anyone",
      since: new Date(FIRST.getTime() + 1000),
    });
  });

  test("is for the owner of its space alone, who finds no other", async () => {
    const { open, close, opensTo } = setup();

    expect(await open(viewer)).toEqual(notFound);
    expect(await open(stranger)).toEqual(notFound);
    expect(await open(owner, missing)).toEqual(notFound);
    expect(await opensTo()).toEqual({ kind: "invited" });

    await open();
    expect(await close(viewer)).toEqual(notFound);
    expect(await close(stranger)).toEqual(notFound);
    expect(await close(owner, missing)).toEqual(notFound);
    expect(await opensTo()).toEqual({ kind: "anyone", since: FIRST });
  });

  test("makes none public where public links are switched off, and still takes back one that is", async () => {
    const { store, open, close, opensTo } = setup({ publicLinks: false });

    expect(await open()).toEqual({ ok: false, error: "public-links-off" });
    expect(await opensTo()).toEqual({ kind: "invited" });

    await store.prototypes.open(hero.id, owner, {
      kind: "anyone",
      since: FIRST,
    });
    expect(await close()).toEqual(done);
    expect(await opensTo()).toEqual({ kind: "invited" });
  });
});

test("a public prototype gives someone who was not invited nothing in the application, neither its name nor its picture", async () => {
  const { store, open } = setup();
  await publishIn(store, hero.id, (latest) =>
    versionAfter(latest, {
      prototypeId: hero.id,
      files,
      createdAt: FIRST,
      client: undefined,
    }),
  );
  await store.previews.keep(hero.id, 1, pictureOf(1));
  await open();
  const seenBy = async (who: typeof owner) => {
    const at = { space: landing.slug, prototypeId: hero.id };
    const shared = listSpacesSharedWithMe(store);
    return {
      space: (await viewSpace(store).execute({ actor: who, ...at })).ok,
      picture: await showPreview(store).execute({ viewer: who, ...at }),
      views: await canViewPrototype(store).execute({ viewer: who, ...at }),
      manages: (await viewPrototype(store).execute({ actor: who, ...at })).ok,
      shared: await shared.execute({ actor: who }),
      listed: await listSpaces({
        ...store,
        listMySpaces: { execute: async () => [] },
        listSpacesSharedWithMe: shared,
      }).execute({ actor: who }),
    };
  };

  expect(await seenBy(stranger)).toEqual({
    space: false,
    picture: undefined,
    views: false,
    manages: false,
    shared: [],
    listed: { owned: [], shared: [] },
  });
  // Who was invited is given the same as before.
  expect(await seenBy(viewer)).toMatchObject({
    space: true,
    picture: { number: 1 },
    views: true,
    shared: [landing],
  });
});
