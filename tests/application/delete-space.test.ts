import { describe, expect, test } from "vitest";
import { deleteSpace } from "../../src/application/delete-space.ts";
import { foundSpaceAccess, grant } from "../../src/domain/access.ts";
import { type Email, parseEmail } from "../../src/domain/email.ts";
import {
  type Prototype,
  parsePrototypeId,
  parsePrototypeLabel,
} from "../../src/domain/prototype.ts";
import {
  parseSpaceName,
  parseSpaceSlug,
  type Space,
} from "../../src/domain/space.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const owner = unwrap(parseEmail("owner@example.com"));
const member = unwrap(parseEmail("member@example.com"));
const stranger = unwrap(parseEmail("stranger@example.com"));

function space(slug: string): Space {
  return {
    slug: unwrap(parseSpaceSlug(slug)),
    name: unwrap(parseSpaceName("Landing pages")),
    createdAt: new Date("2026-01-01T00:00:00Z"),
  };
}

function prototypeOf(id: string, spaceOf: Space): Prototype {
  return {
    id: unwrap(parsePrototypeId(id)),
    spaceId: spaceOf.slug,
    label: unwrap(parsePrototypeLabel("Hero v2")),
    createdAt: new Date("2026-01-02T00:00:00Z"),
    openTo: { kind: "invited" },
  };
}

const landing = space("k3x9q2m7a1b4");
const clients = space("a1b2c3d4e5f6");
const missing = space("zzzzzzzzzzzz");
const hero = prototypeOf("p1aaaaaaaaaa", landing);
const pricing = prototypeOf("p2aaaaaaaaaa", landing);
const portal = prototypeOf("p3aaaaaaaaaa", clients);
const now = new Date("2026-03-01T00:00:00Z");

const DELETED = { ok: true, value: undefined };
const notFound = { ok: false, error: "space-not-found" };

function setup() {
  const store = inMemoryStore({
    spaces: [
      {
        space: landing,
        access: unwrap(
          grant(foundSpaceAccess(owner), owner, member, { scope: "space" }),
        ),
      },
      { space: clients, access: foundSpaceAccess(member) },
    ],
    prototypes: [hero, pricing, portal],
  });
  const useCase = deleteSpace({ ...store, clock: { now: () => now } });
  return {
    store,
    deleteAs: (actor: Email, target = landing) =>
      useCase.execute({ actor, space: target.slug }),
  };
}

describe("DeleteSpace", () => {
  test("deletes a space and its prototypes for its owner, and no other space", async () => {
    const { store, deleteAs } = setup();

    expect(await deleteAs(owner)).toEqual(DELETED);
    expect(
      await store.spaces.findBySlugs([landing.slug, clients.slug]),
    ).toEqual([clients]);
    expect(await store.prototypes.findById(hero.id)).toBeUndefined();
    expect(await store.prototypes.findById(pricing.id)).toBeUndefined();
    expect(await store.prototypes.findById(portal.id)).toEqual(portal);
  });

  test.each([
    ["a member of the space", member, landing],
    ["someone the space was not shared with", stranger, landing],
    ["the owner of another space", owner, clients],
    ["a space that does not exist", owner, missing],
  ])(
    "refuses %s, as a missing space, and deletes nothing",
    async (_, actor, target) => {
      const { store, deleteAs } = setup();

      expect(await deleteAs(actor, target)).toEqual(notFound);
      expect(
        await store.spaces.findBySlugs([landing.slug, clients.slug]),
      ).toEqual([landing, clients]);
      expect(await store.prototypes.findBySpace(landing.slug)).toEqual([
        hero,
        pricing,
      ]);
    },
  );

  test("answers a second deletion as a missing space", async () => {
    const { deleteAs } = setup();
    await deleteAs(owner);

    expect(await deleteAs(owner)).toEqual(notFound);
  });

  test("answers as a missing space when another deletion got in first", async () => {
    const { store } = setup();
    const useCase = deleteSpace({
      ...store,
      spaces: { ...store.spaces, delete: async () => false },
      clock: { now: () => now },
    });

    expect(
      await useCase.execute({ actor: owner, space: landing.slug }),
    ).toEqual(notFound);
  });

  test("tells the storage the instant it asks for, of the clock", async () => {
    const { store } = setup();
    const told: unknown[] = [];
    const useCase = deleteSpace({
      ...store,
      spaces: {
        ...store.spaces,
        async delete(slug, instant) {
          told.push([slug, instant()]);
          return true;
        },
      },
      clock: { now: () => now },
    });

    await useCase.execute({ actor: owner, space: landing.slug });

    expect(told).toEqual([[landing.slug, now]]);
  });
});
