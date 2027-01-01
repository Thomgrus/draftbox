import { expect, test } from "vitest";
import { showPreview } from "../../src/application/show-preview.ts";
import { foundSpaceAccess, grant } from "../../src/domain/access.ts";
import type { PrototypeId } from "../../src/domain/prototype.ts";
import {
  clients,
  files,
  guest,
  hero,
  landing,
  owner,
  portal,
  pricing,
  publishIn,
  viewer,
} from "../contracts/store.ts";
import { pictureOf } from "../picture.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

// A space where Hero is shared with the guest alone, and the version of
// Hero and of Pricing each have a picture.
async function setup() {
  const store = inMemoryStore({
    spaces: [
      {
        space: landing,
        access: unwrap(
          grant(foundSpaceAccess(owner), owner, guest, {
            scope: "prototype",
            prototypeId: hero.id,
          }),
        ),
      },
      { space: clients, access: foundSpaceAccess(owner) },
    ],
    prototypes: [hero, pricing, portal],
  });
  const publish = (prototypeId: PrototypeId, number: number) =>
    publishIn(store, prototypeId, () => ({
      prototypeId,
      number,
      files,
      createdAt: new Date(Date.UTC(2026, 1, number)),
      client: undefined,
    }));
  await publish(hero.id, 1);
  await publish(pricing.id, 1);
  await store.previews.keep(hero.id, 1, pictureOf(1));
  await store.previews.keep(pricing.id, 1, pictureOf(2));
  return { store, publish, show: showPreview(store) };
}

test("shows the picture of the latest version to who may view the prototype", async () => {
  const { show, store } = await setup();

  for (const someone of [owner, guest]) {
    const shown = await show.execute({
      viewer: someone,
      space: landing.slug,
      prototypeId: hero.id,
    });
    expect(shown?.number).toBe(1);
    expect(await shown?.picture()).toEqual(pictureOf(1));
  }
  expect(store.events).toEqual([]);
});

test("shows nothing to who may not view the prototype, and the journal is told", async () => {
  const { show, store } = await setup();
  const asked = { space: landing.slug, prototypeId: pricing.id };

  expect(await show.execute({ viewer: guest, ...asked })).toBeUndefined();
  expect(await show.execute({ viewer, ...asked })).toBeUndefined();

  const refused = {
    kind: "access-refused",
    space: landing.slug,
    target: { scope: "prototype", prototypeId: pricing.id },
  };
  expect(store.events).toEqual([refused, refused]);
});

test("shows nothing of a prototype at the address of another space, of one that is gone, nor of one with no version", async () => {
  const { show, store } = await setup();
  const ask = (space: typeof landing, prototypeId: PrototypeId) =>
    show.execute({ viewer: owner, space: space.slug, prototypeId });
  await store.prototypes.delete(pricing.id, () => new Date());

  expect(await ask(clients, hero.id)).toBeUndefined();
  expect(await ask(landing, pricing.id)).toBeUndefined();
  expect(await ask(clients, portal.id)).toBeUndefined();
});

test("shows nothing once a newer version is published, until that one has its picture", async () => {
  const { show, publish, store } = await setup();
  const asked = { viewer: owner, space: landing.slug, prototypeId: hero.id };
  const before = await show.execute(asked);

  await publish(hero.id, 2);
  expect(await show.execute(asked)).toBeUndefined();

  await store.previews.keep(hero.id, 2, pictureOf(3));
  const after = await show.execute(asked);
  expect(after?.number).toBe(2);
  expect(await after?.picture()).toEqual(pictureOf(3));
  // Nor is the new one shown in place of the one that was asked for.
  expect(await before?.picture()).toBeUndefined();
});
