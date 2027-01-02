import { describe, expect, test } from "vitest";
import { viewPrototype } from "../../src/application/view-prototype.ts";
import { foundSpaceAccess, grant } from "../../src/domain/access.ts";
import { type Email, parseEmail } from "../../src/domain/email.ts";
import { LIMITS } from "../../src/domain/limits.ts";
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
import { parseManifest } from "../../src/domain/version.ts";
import { publishIn } from "../contracts/store.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const owner = unwrap(parseEmail("owner@example.com"));
const member = unwrap(parseEmail("member@example.com"));
const helen = unwrap(parseEmail("helen@example.com"));
const zoe = unwrap(parseEmail("zoe@example.com"));
const adam = unwrap(parseEmail("adam@example.com"));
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
const files = unwrap(
  parseManifest([
    { path: "index.html", hash: "a".repeat(64), size: 120 },
    { path: "css/site.css", hash: "b".repeat(64), size: 40 },
  ]),
);
const at = (number: number) => new Date(Date.UTC(2026, 2, number));

const notFound = { ok: false, error: "prototype-not-found" };

async function setup(published = 2) {
  const shared = [
    [member, { scope: "space" }],
    [helen, { scope: "space" }],
    [zoe, { scope: "prototype", prototypeId: hero.id }],
    [adam, { scope: "prototype", prototypeId: hero.id }],
    [zoe, { scope: "prototype", prototypeId: pricing.id }],
  ] as const;
  const store = inMemoryStore({
    spaces: [
      {
        space: landing,
        access: shared.reduce(
          (access, [email, target]) =>
            unwrap(grant(access, owner, email, target)),
          foundSpaceAccess(owner),
        ),
      },
    ],
    prototypes: [hero, pricing, orphan],
  });
  for (let number = 1; number <= published; number += 1) {
    await publishIn(
      store,
      hero.id,
      () => ({
        prototypeId: hero.id,
        number,
        files,
        createdAt: at(number),
        client: undefined,
      }),
      LIMITS.versionsPerPrototype + 1,
    );
  }
  const useCase = viewPrototype(store);
  return {
    store,
    viewAs: (actor: Email, prototype = hero) =>
      useCase.execute({ actor, prototypeId: prototype.id }),
  };
}

describe("ViewPrototype", () => {
  test("shows the owner of the space the prototype, its space, who it is shared with on its own, who views the whole space and its versions, the newest first", async () => {
    const { viewAs } = await setup();

    expect(await viewAs(owner)).toEqual({
      ok: true,
      value: {
        space: landing,
        prototype: hero,
        viewers: [adam, zoe],
        spaceViewers: [helen, member],
        versions: [
          { number: 2, createdAt: at(2), files: 2, size: 160 },
          { number: 1, createdAt: at(1), files: 2, size: 160 },
        ],
      },
    });
  });

  test("shows a prototype that is shared with no one on its own and has no version", async () => {
    const { store, viewAs } = await setup();
    await store.access.update(landing.slug, (access) => ({
      ok: true,
      value: { ...access, prototypeViewers: new Map() },
    }));

    expect(await viewAs(owner, pricing)).toEqual({
      ok: true,
      value: {
        space: landing,
        prototype: pricing,
        viewers: [],
        spaceViewers: [helen, member],
        versions: [],
      },
    });
  });

  test("shows as many of the latest versions as the limits list, and no more", async () => {
    const { viewAs } = await setup(LIMITS.versionsPerPrototype + 1);

    const viewed = unwrap(await viewAs(owner));

    expect(viewed.versions).toHaveLength(LIMITS.versionsPerPrototype);
    expect(viewed.versions.at(0)?.number).toBe(LIMITS.versionsPerPrototype + 1);
    expect(viewed.versions.at(-1)?.number).toBe(2);
  });

  test.each([
    ["a member of the space", member, hero],
    ["someone the prototype is shared with", zoe, hero],
    ["someone nothing was shared with", stranger, hero],
    ["a prototype that does not exist", owner, gone],
    ["a prototype whose space is missing", owner, orphan],
  ])(
    "shows %s nothing, as a missing prototype",
    async (_, actor, prototype) => {
      const { viewAs } = await setup();

      expect(await viewAs(actor, prototype)).toEqual(notFound);
    },
  );

  test.each([
    ["the space", { spaces: { findBySlugs: async () => [] } }],
    ["its access", { access: { find: async () => undefined } }],
  ])(
    "answers as a missing prototype when %s is gone meanwhile",
    async (_, missing) => {
      const { store } = await setup();
      const useCase = viewPrototype({ ...store, ...missing });

      expect(
        await useCase.execute({ actor: owner, prototypeId: hero.id }),
      ).toEqual(notFound);
    },
  );
});
