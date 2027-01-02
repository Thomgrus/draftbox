import { describe, expect, test } from "vitest";
import { canViewPrototype } from "../../src/application/can-view-prototype.ts";
import { grantAccess } from "../../src/application/grant-access.ts";
import { revokeAccess } from "../../src/application/revoke-access.ts";
import {
  type AccessTarget,
  foundSpaceAccess,
  grant,
} from "../../src/domain/access.ts";
import { parseEmail } from "../../src/domain/email.ts";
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
const viewer = unwrap(parseEmail("viewer@example.com"));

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
const pricing = space("a1b2c3d4e5f6");
const missingSpace = space("zzzzzzzzzzzz");
const prototype = prototypeOf("p1aaaaaaaaaa", landing);
const pricingPrototype = prototypeOf("p2aaaaaaaaaa", pricing);
const orphanPrototype = prototypeOf("p3aaaaaaaaaa", missingSpace);
const gonePrototypeId = unwrap(parsePrototypeId("p4aaaaaaaaaa"));

const wholeSpace: AccessTarget = { scope: "space" };
const onePrototype: AccessTarget = {
  scope: "prototype",
  prototypeId: prototype.id,
};

function setup(sharedWithViewer: readonly AccessTarget[] = []) {
  const landingAccess = sharedWithViewer.reduce(
    (access, target) => unwrap(grant(access, owner, viewer, target)),
    foundSpaceAccess(owner),
  );
  const store = inMemoryStore({
    spaces: [
      { space: landing, access: landingAccess },
      { space: pricing, access: foundSpaceAccess(owner) },
    ],
    prototypes: [prototype, pricingPrototype, orphanPrototype],
  });
  const view = canViewPrototype(store);
  return {
    grant: grantAccess(store),
    revoke: revokeAccess(store),
    view,
    viewerCanView: () => view.execute({ viewer, prototypeId: prototype.id }),
  };
}

const notFound = { ok: false, error: "space-not-found" };
const done = { ok: true, value: undefined };

describe("CanViewPrototype", () => {
  test("lets a viewer granted on the space view its prototype", async () => {
    expect(await setup([wholeSpace]).viewerCanView()).toBe(true);
  });

  test("denies a viewer without a grant", async () => {
    expect(await setup().viewerCanView()).toBe(false);
  });

  test("denies a missing prototype, even to a space owner", async () => {
    const { view } = setup();

    expect(
      await view.execute({
        viewer: owner,
        prototypeId: gonePrototypeId,
      }),
    ).toBe(false);
  });

  test("denies a prototype whose space is missing", async () => {
    const { view } = setup();

    expect(
      await view.execute({ viewer: owner, prototypeId: orphanPrototype.id }),
    ).toBe(false);
  });
});

describe.each([
  ["GrantAccess", "grant"],
  ["RevokeAccess", "revoke"],
] as const)("%s", (_, useCase) => {
  test("refuses a space that does not exist", async () => {
    const result = await setup()[useCase].execute({
      actor: owner,
      space: missingSpace.slug,
      email: viewer,
      target: wholeSpace,
    });

    expect(result).toEqual(notFound);
  });

  test("refuses an actor who does not own the space, as a missing space", async () => {
    const result = await setup([wholeSpace])[useCase].execute({
      actor: viewer,
      space: landing.slug,
      email: viewer,
      target: wholeSpace,
    });

    expect(result).toEqual(notFound);
  });

  test.each([
    ["does not exist", gonePrototypeId],
    ["belongs to another space", pricingPrototype.id],
  ])(
    "refuses a prototype that %s, as a missing space, and stores nothing",
    async (_, prototypeId) => {
      const store = inMemoryStore({
        spaces: [{ space: landing, access: foundSpaceAccess(owner) }],
        prototypes: [prototype, pricingPrototype],
      });
      const stored: unknown[] = [];
      const make = useCase === "grant" ? grantAccess : revokeAccess;
      const result = await make({
        ...store,
        access: {
          update: (...change) => {
            stored.push(change);
            return store.access.update(...change);
          },
        },
      }).execute({
        actor: owner,
        space: landing.slug,
        email: viewer,
        target: { scope: "prototype", prototypeId },
      });

      expect(result).toEqual(notFound);
      expect(stored).toEqual([]);
    },
  );
});

describe("GrantAccess", () => {
  test.each([
    ["the whole space", wholeSpace],
    ["one prototype", onePrototype],
  ])("lets the owner grant access to %s", async (_, target) => {
    const { grant: useCase, viewerCanView } = setup();

    const result = await useCase.execute({
      actor: owner,
      space: landing.slug,
      email: viewer,
      target,
    });

    expect(result).toEqual(done);
    expect(await viewerCanView()).toBe(true);
  });

  test.each([
    ["does not exist", gonePrototypeId],
    ["belongs to another space", pricingPrototype.id],
  ])(
    "refuses the owner their own address on a prototype that %s, as a missing space",
    async (_, prototypeId) => {
      const result = await setup().grant.execute({
        actor: owner,
        space: landing.slug,
        email: owner,
        target: { scope: "prototype", prototypeId },
      });

      expect(result).toEqual(notFound);
    },
  );

  test("refuses a prototype deleted while it is shared, as a missing space", async () => {
    const store = inMemoryStore({
      spaces: [{ space: landing, access: foundSpaceAccess(owner) }],
      prototypes: [prototype],
    });
    const useCase = grantAccess({
      ...store,
      access: {
        async update(...change) {
          await store.prototypes.delete(prototype.id, () => new Date());
          return store.access.update(...change);
        },
      },
    });

    const result = await useCase.execute({
      actor: owner,
      space: landing.slug,
      email: viewer,
      target: onePrototype,
    });

    expect(result).toEqual(notFound);
  });

  test("refuses the owner a grant beyond the 500 a space holds", async () => {
    const { grant: useCase, viewerCanView } = setup();
    for (let index = 0; index < 500; index += 1) {
      await useCase.execute({
        actor: owner,
        space: landing.slug,
        email: unwrap(parseEmail(`viewer${index}@example.com`)),
        target: wholeSpace,
      });
    }

    const result = await useCase.execute({
      actor: owner,
      space: landing.slug,
      email: viewer,
      target: wholeSpace,
    });

    expect(result).toEqual({ ok: false, error: "too-many-grants" });
    expect(await viewerCanView()).toBe(false);
  });

  test("grants nothing when refused", async () => {
    const { grant: useCase, viewerCanView } = setup();

    await useCase.execute({
      actor: viewer,
      space: landing.slug,
      email: viewer,
      target: wholeSpace,
    });

    expect(await viewerCanView()).toBe(false);
  });
});

describe("RevokeAccess", () => {
  test.each([
    ["the whole space", wholeSpace],
    ["one prototype", onePrototype],
  ])("lets the owner revoke access to %s", async (_, target) => {
    const { revoke, viewerCanView } = setup([target]);

    const result = await revoke.execute({
      actor: owner,
      space: landing.slug,
      email: viewer,
      target,
    });

    expect(result).toEqual({ ok: true, value: { changed: true } });
    expect(await viewerCanView()).toBe(false);
  });

  test.each([
    ["the whole space", wholeSpace],
    ["one prototype", onePrototype],
  ])(
    "says that nothing changed when someone never had what is taken back: %s",
    async (_, target) => {
      const { revoke } = setup();

      const result = await revoke.execute({
        actor: owner,
        space: landing.slug,
        email: viewer,
        target,
      });

      expect(result).toEqual({ ok: true, value: { changed: false } });
    },
  );

  test("revokes nothing when refused", async () => {
    const { revoke, viewerCanView } = setup([wholeSpace]);

    await revoke.execute({
      actor: viewer,
      space: landing.slug,
      email: viewer,
      target: wholeSpace,
    });

    expect(await viewerCanView()).toBe(true);
  });
});
