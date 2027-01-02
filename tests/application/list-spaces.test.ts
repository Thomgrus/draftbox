import { expect, test } from "vitest";
import { listMySpaces } from "../../src/application/list-my-spaces.ts";
import { listSpaces } from "../../src/application/list-spaces.ts";
import { listSpacesSharedWithMe } from "../../src/application/list-spaces-shared-with-me.ts";
import { foundSpaceAccess, grant } from "../../src/domain/access.ts";
import { parsePrototypeId } from "../../src/domain/prototype.ts";
import { parseSpaceSlug } from "../../src/domain/space.ts";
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
  space,
  viewer,
} from "../contracts/store.ts";
import { pictureOf } from "../picture.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

test("tells someone of the spaces they own, then of those shared with them, each with what they can view in it and no more", async () => {
  const empty = space("z1b2c3d4e5f6", "Empty");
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
      { space: clients, access: foundSpaceAccess(guest) },
      { space: empty, access: foundSpaceAccess(guest) },
    ],
    prototypes: [hero, pricing, portal],
  });
  const at = (day: number) => new Date(Date.UTC(2026, 1, day));
  for (const [prototypeId, day] of [
    [hero.id, 3],
    [pricing.id, 9],
  ] as const) {
    await publishIn(store, prototypeId, () => ({
      prototypeId,
      number: 1,
      files,
      createdAt: at(day),
      client: undefined,
    }));
  }
  await store.previews.keep(pricing.id, 1, pictureOf(1));
  const list = listSpaces({
    listMySpaces: listMySpaces(store),
    listSpacesSharedWithMe: listSpacesSharedWithMe(store),
    access: store.access,
  });

  expect(await list.execute({ actor: guest })).toStrictEqual({
    owned: [
      {
        space: clients,
        holds: { prototypes: 1, madePublic: 0, published: undefined },
      },
      { space: empty, holds: undefined },
    ],
    // Not the other prototype, nor when it was published, nor its picture.
    shared: [
      {
        space: landing,
        holds: {
          prototypes: 1,
          madePublic: 0,
          published: { last: at(3), pictured: [] },
        },
      },
    ],
  });
  expect(await list.execute({ actor: owner })).toStrictEqual({
    owned: [
      {
        space: landing,
        holds: {
          prototypes: 2,
          madePublic: 0,
          published: { last: at(9), pictured: [pricing.id] },
        },
      },
    ],
    shared: [],
  });
  expect(await list.execute({ actor: viewer })).toStrictEqual({
    owned: [],
    shared: [],
  });
});

test("tells first of the space where something was published last, of those owned and of those shared, and names three pictured prototypes of each at most", async () => {
  const at = (day: number) => new Date(Date.UTC(2026, 1, day));
  const spaces = ["a", "b", "c", "d"].map((letter, index) => ({
    ...space(letter.repeat(12)),
    createdAt: at(index + 1),
  }));
  const [a, b, c, d] = spaces.map(({ slug }) => slug);
  const store = inMemoryStore({
    spaces: spaces.map((each) => ({
      space: each,
      access: unwrap(
        grant(foundSpaceAccess(owner), owner, guest, { scope: "space" }),
      ),
    })),
    // Four in the first space, the oldest, and one in the third.
    prototypes: [a, a, a, a, c].map((slug, index) => ({
      ...hero,
      id: unwrap(parsePrototypeId(`p${index}`.padEnd(12, "x"))),
      spaceId: unwrap(parseSpaceSlug(slug ?? "")),
    })),
  });
  for (const index of [0, 1, 2, 3, 4]) {
    const prototypeId = unwrap(parsePrototypeId(`p${index}`.padEnd(12, "x")));
    await publishIn(store, prototypeId, () => ({
      prototypeId,
      number: 1,
      files,
      createdAt: at(20 - index),
      client: undefined,
    }));
    await store.previews.keep(prototypeId, 1, pictureOf(1));
  }
  const list = listSpaces({
    listMySpaces: listMySpaces(store),
    listSpacesSharedWithMe: listSpacesSharedWithMe(store),
    access: store.access,
  });

  const { owned } = await list.execute({ actor: owner });
  const { shared } = await list.execute({ actor: guest });

  for (const listed of [owned, shared]) {
    expect(listed.map(({ space: { slug } }) => slug)).toEqual([a, c, d, b]);
    expect(listed[0]?.holds?.published?.pictured).toEqual([
      "p0xxxxxxxxxx",
      "p1xxxxxxxxxx",
      "p2xxxxxxxxxx",
    ]);
  }
});
