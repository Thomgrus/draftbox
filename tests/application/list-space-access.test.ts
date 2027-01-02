import { describe, expect, test } from "vitest";
import { listSpaceAccess } from "../../src/application/list-space-access.ts";
import {
  foundSpaceAccess,
  grant,
  type SpaceAccess,
} from "../../src/domain/access.ts";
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
const anna = unwrap(parseEmail("anna@example.com"));
const zoe = unwrap(parseEmail("zoe@example.com"));
const stranger = unwrap(parseEmail("stranger@example.com"));

const landing: Space = {
  slug: unwrap(parseSpaceSlug("k3x9q2m7a1b4")),
  name: unwrap(parseSpaceName("Landing pages")),
  createdAt: new Date("2026-01-01T00:00:00Z"),
};

function prototype(id: string, label: string, createdAt: string): Prototype {
  return {
    id: unwrap(parsePrototypeId(id)),
    spaceId: landing.slug,
    label: unwrap(parsePrototypeLabel(label)),
    createdAt: new Date(createdAt),
    openTo: { kind: "invited" },
  };
}

const hero = prototype("p1aaaaaaaaaa", "Hero", "2026-01-10T00:00:00Z");
const pricing = prototype("p2aaaaaaaaaa", "Pricing", "2026-02-10T00:00:00Z");
// Created at the instant Pricing was.
const twin = prototype("p0aaaaaaaaaa", "Twin", "2026-02-10T00:00:00Z");
const unshared = prototype("p3aaaaaaaaaa", "Draft", "2026-03-10T00:00:00Z");

const notFound = { ok: false, error: "space-not-found" };

// The access of the space once its owner let each of some people into the
// whole of it, or into one prototype.
function shared(
  ...grants: readonly (readonly [Email, Prototype?])[]
): SpaceAccess {
  return grants.reduce(
    (access, [email, one]) =>
      unwrap(
        grant(
          access,
          owner,
          email,
          one === undefined
            ? { scope: "space" }
            : { scope: "prototype", prototypeId: one.id },
        ),
      ),
    foundSpaceAccess(owner),
  );
}

function setup(access: SpaceAccess) {
  const store = inMemoryStore({
    spaces: [{ space: landing, access }],
    prototypes: [hero, pricing, twin, unshared],
  });
  const list = listSpaceAccess(store);
  return {
    store,
    listAs: (actor: Email, space = landing.slug) =>
      list.execute({ actor, space }),
  };
}

describe("ListSpaceAccess", () => {
  test("tells the owner of a space nobody else was let into that nobody was", async () => {
    const { listAs } = setup(foundSpaceAccess(owner));

    expect(await listAs(owner)).toEqual({
      ok: true,
      value: { space: landing, viewers: [], openToAnyone: [], shares: [] },
    });
  });

  test("tells the owner who views the whole space, in the order of their characters", async () => {
    const { listAs } = setup(shared([zoe], [anna]));

    expect(unwrap(await listAs(owner)).viewers).toEqual([anna, zoe]);
  });

  test("tells the owner each prototype shared on its own, the newest first and by id at one instant, with whom", async () => {
    const { listAs } = setup(
      shared([zoe, hero], [anna, hero], [anna, pricing], [zoe, twin], [zoe]),
    );

    expect(unwrap(await listAs(owner))).toEqual({
      space: landing,
      viewers: [zoe],
      openToAnyone: [],
      shares: [
        { prototype: twin, viewers: [zoe] },
        { prototype: pricing, viewers: [anna] },
        { prototype: hero, viewers: [anna, zoe] },
      ],
    });
  });

  test("tells the owner the prototypes that are public, the newest first and by id at one instant, shared on their own or not", async () => {
    const { listAs, store } = setup(shared([anna, hero]));
    const since = new Date("2026-03-11T00:00:00Z");
    for (const { id } of [hero, pricing, twin]) {
      await store.prototypes.open(id, owner, { kind: "anyone", since });
    }

    const listed = unwrap(await listAs(owner));

    expect(listed.openToAnyone.map(({ id }) => id)).toEqual([
      twin.id,
      pricing.id,
      hero.id,
    ]);
    expect(listed.shares).toHaveLength(1);

    // Where an installation lets none be.
    const off = listSpaceAccess({ ...store, publicLinks: false });
    expect(
      unwrap(await off.execute({ actor: owner, space: landing.slug })),
    ).toMatchObject({ openToAnyone: [], shares: [{ viewers: [anna] }] });
  });

  test("leaves out a prototype whose last share was taken back", async () => {
    const { listAs, store } = setup(shared([anna, hero]));
    await store.access.update(landing.slug, (access) => ({
      ok: true,
      value: {
        ...access,
        prototypeViewers: new Map([[hero.id, new Set<Email>()]]),
      },
    }));

    expect(unwrap(await listAs(owner)).shares).toEqual([]);
  });

  test("reads as a missing space for anyone but its owner, and for a space that is not", async () => {
    const { listAs } = setup(shared([anna], [zoe, hero]));

    expect(await listAs(anna)).toEqual(notFound);
    expect(await listAs(zoe)).toEqual(notFound);
    expect(await listAs(stranger)).toEqual(notFound);
    expect(await listAs(owner, unwrap(parseSpaceSlug("zzzzzzzzzzzz")))).toEqual(
      notFound,
    );
  });

  test.each([
    { gone: "spaces", findBySlugs: async () => [] },
    { gone: "access", find: async () => undefined },
  ])(
    "reads a space whose $gone are gone by the time it looks as a missing space",
    async ({ gone: _, ...removed }) => {
      const { store } = setup(foundSpaceAccess(owner));
      const list = listSpaceAccess({
        spaces: { ...store.spaces, ...removed },
        access: { ...store.access, ...removed },
        prototypes: store.prototypes,
        journal: store.journal,
        publicLinks: true,
      });

      expect(await list.execute({ actor: owner, space: landing.slug })).toEqual(
        notFound,
      );
    },
  );
});
