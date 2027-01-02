import { describe, expect, test } from "vitest";
import { deletePrototype } from "../../src/application/delete-prototype.ts";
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
const hero = prototypeOf("p1aaaaaaaaaa", landing);
const pricing = prototypeOf("p2aaaaaaaaaa", landing);
const orphan = prototypeOf("p3aaaaaaaaaa", space("zzzzzzzzzzzz"));
const gone = prototypeOf("p4aaaaaaaaaa", landing);
const now = new Date("2026-03-01T00:00:00Z");

const DELETED = { ok: true, value: undefined };
const notFound = { ok: false, error: "prototype-not-found" };

function setup() {
  const store = inMemoryStore({
    spaces: [
      {
        space: landing,
        access: unwrap(
          grant(foundSpaceAccess(owner), owner, member, { scope: "space" }),
        ),
      },
    ],
    prototypes: [hero, pricing, orphan],
  });
  const useCase = deletePrototype({ ...store, clock: { now: () => now } });
  return {
    store,
    deleteAs: (actor: Email, prototype = hero) =>
      useCase.execute({ actor, prototypeId: prototype.id }),
  };
}

describe("DeletePrototype", () => {
  test("deletes a prototype for the owner of its space, and no other", async () => {
    const { store, deleteAs } = setup();

    expect(await deleteAs(owner)).toEqual(DELETED);
    expect(await store.prototypes.findBySpace(landing.slug)).toEqual([pricing]);
  });

  test.each([
    ["a member of the space", member, hero],
    ["someone the space was not shared with", stranger, hero],
    ["a prototype that does not exist", owner, gone],
    ["a prototype whose space is missing", owner, orphan],
  ])(
    "refuses %s, as a missing prototype, and deletes nothing",
    async (_, actor, prototype) => {
      const { store, deleteAs } = setup();

      expect(await deleteAs(actor, prototype)).toEqual(notFound);
      expect(await store.prototypes.findBySpace(landing.slug)).toEqual([
        hero,
        pricing,
      ]);
      expect(await store.prototypes.findById(orphan.id)).toEqual(orphan);
    },
  );

  test("answers a second deletion as a missing prototype", async () => {
    const { deleteAs } = setup();
    await deleteAs(owner);

    expect(await deleteAs(owner)).toEqual(notFound);
  });

  test("answers as a missing prototype when another deletion got in first", async () => {
    const store = inMemoryStore({
      spaces: [{ space: landing, access: foundSpaceAccess(owner) }],
      prototypes: [hero],
    });
    const useCase = deletePrototype({
      ...store,
      prototypes: { ...store.prototypes, delete: async () => false },
      clock: { now: () => now },
    });

    expect(
      await useCase.execute({ actor: owner, prototypeId: hero.id }),
    ).toEqual(notFound);
  });

  test("tells the storage the instant it asks for, of the clock", async () => {
    const store = inMemoryStore({
      spaces: [{ space: landing, access: foundSpaceAccess(owner) }],
      prototypes: [hero],
    });
    const told: unknown[] = [];
    const useCase = deletePrototype({
      ...store,
      prototypes: {
        ...store.prototypes,
        async delete(id, instant) {
          told.push([id, instant()]);
          return true;
        },
      },
      clock: { now: () => now },
    });

    await useCase.execute({ actor: owner, prototypeId: hero.id });

    expect(told).toEqual([[hero.id, now]]);
  });
});
