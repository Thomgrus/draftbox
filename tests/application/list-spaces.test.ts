import { expect, test } from "vitest";
import { listMySpaces } from "../../src/application/list-my-spaces.ts";
import { listSpaces } from "../../src/application/list-spaces.ts";
import { listSpacesSharedWithMe } from "../../src/application/list-spaces-shared-with-me.ts";
import { foundSpaceAccess, grant } from "../../src/domain/access.ts";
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
  const list = listSpaces({
    listMySpaces: listMySpaces(store),
    listSpacesSharedWithMe: listSpacesSharedWithMe(store),
    access: store.access,
  });

  expect(await list.execute({ actor: guest })).toStrictEqual({
    owned: [
      { space: clients, holds: { prototypes: 1, published: undefined } },
      { space: empty, holds: undefined },
    ],
    // Not the other prototype, nor when it was published.
    shared: [{ space: landing, holds: { prototypes: 1, published: at(3) } }],
  });
  expect(await list.execute({ actor: owner })).toStrictEqual({
    owned: [{ space: landing, holds: { prototypes: 2, published: at(9) } }],
    shared: [],
  });
  expect(await list.execute({ actor: viewer })).toStrictEqual({
    owned: [],
    shared: [],
  });
});
