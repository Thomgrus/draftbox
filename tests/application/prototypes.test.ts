import { describe, expect, test } from "vitest";
import { canViewPrototype } from "../../src/application/can-view-prototype.ts";
import { createPrototype } from "../../src/application/create-prototype.ts";
import { grantAccess } from "../../src/application/grant-access.ts";
import { viewSpace } from "../../src/application/view-space.ts";
import { foundSpaceAccess, grant } from "../../src/domain/access.ts";
import { type Email, parseEmail } from "../../src/domain/email.ts";
import { parsePrototypeId } from "../../src/domain/prototype.ts";
import {
  parseSpaceName,
  parseSpaceSlug,
  type Space,
} from "../../src/domain/space.ts";
import { files, hero, pricing, publishIn } from "../contracts/store.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const owner = unwrap(parseEmail("owner@example.com"));
const member = unwrap(parseEmail("member@example.com"));
const guest = unwrap(parseEmail("guest@example.com"));
const stranger = unwrap(parseEmail("stranger@example.com"));

function space(slug: string): Space {
  return {
    slug: unwrap(parseSpaceSlug(slug)),
    name: unwrap(parseSpaceName("Landing pages")),
    createdAt: new Date("2026-01-01T00:00:00Z"),
  };
}

const landing = space("k3x9q2m7a1b4");
const missingSpace = space("zzzzzzzzzzzz");

const firstId = unwrap(parsePrototypeId("p1aaaaaaaaaa"));
const secondId = unwrap(parsePrototypeId("p2aaaaaaaaaa"));
const thirdId = unwrap(parsePrototypeId("p3aaaaaaaaaa"));

const january = new Date("2026-01-10T00:00:00Z");
const february = new Date("2026-02-10T00:00:00Z");
const march = new Date("2026-03-10T00:00:00Z");

const notFound = { ok: false, error: "space-not-found" };

// Each created prototype takes the next id and the next date.
function setup(
  ids = [firstId, secondId, thirdId],
  dates = [january, february, march],
) {
  const store = inMemoryStore({
    spaces: [
      {
        space: landing,
        access: unwrap(
          grant(foundSpaceAccess(owner), owner, member, { scope: "space" }),
        ),
      },
    ],
  });
  let nextId = 0;
  let nextDate = 0;
  const create = createPrototype({
    access: store.access,
    journal: store.journal,
    prototypes: store.prototypes,
    ids: {
      prototypeId() {
        const id = ids[nextId];
        nextId += 1;
        if (id === undefined) throw new Error("no prototype id left");
        return id;
      },
    },
    clock: {
      now() {
        const now = dates[nextDate];
        nextDate += 1;
        if (now === undefined) throw new Error("no date left");
        return now;
      },
    },
  });
  const view = viewSpace(store);
  return {
    createAs: (actor: Email, label: string, slug = landing.slug) =>
      create.execute({ actor, space: slug, label }),
    viewAs: (actor: Email, slug = landing.slug) =>
      view.execute({ actor, space: slug }),
    // The prototypes of what the actor sees of the space.
    async listAs(actor: Email, slug = landing.slug) {
      const seen = await view.execute({ actor, space: slug });
      return seen.ok
        ? { ok: true as const, value: seen.value.prototypes }
        : seen;
    },
    grant: grantAccess(store),
    view: canViewPrototype(store),
  };
}

describe("CreatePrototype", () => {
  test("lets the owner add a prototype to the space", async () => {
    const { createAs, listAs } = setup();
    const expected = {
      id: firstId,
      spaceId: landing.slug,
      label: "Hero v2",
      openTo: { kind: "invited" as const },
      createdAt: january,
    };

    const result = await createAs(owner, " Hero v2 ");

    expect(result).toEqual({ ok: true, value: expected });
    expect(await listAs(owner)).toEqual({ ok: true, value: [expected] });
  });

  test.each([
    ["a viewer of the space", member, landing],
    ["a stranger to the space", stranger, landing],
    ["an actor naming a space that does not exist", owner, missingSpace],
  ])(
    "refuses %s, as a missing space, and creates nothing",
    async (_, actor, target) => {
      const { createAs, listAs } = setup();

      const result = await createAs(actor, "Hero v2", target.slug);

      expect(result).toEqual(notFound);
      expect(await listAs(owner)).toEqual({ ok: true, value: [] });
    },
  );

  test.each(["   ", "\u200b", "\u3164 \u2800"])(
    "refuses the label %j and creates nothing",
    async (label) => {
      const { createAs, listAs } = setup();

      const result = await createAs(owner, label);

      expect(result).toEqual({ ok: false, error: "invalid-prototype-label" });
      expect(await listAs(owner)).toEqual({ ok: true, value: [] });
    },
  );

  test("refuses an id that is already taken and keeps the first prototype", async () => {
    const { createAs, listAs } = setup([firstId, firstId]);
    const first = unwrap(await createAs(owner, "Hero v2"));

    const result = await createAs(owner, "Pricing table");

    expect(result).toEqual({ ok: false, error: "prototype-id-taken" });
    expect(await listAs(owner)).toEqual({ ok: true, value: [first] });
  });

  test("refuses the owner a 101st prototype in a space that holds 100, and anyone else as a missing space", async () => {
    const { createAs, listAs } = setup(
      Array.from({ length: 101 }, (_, index) =>
        unwrap(parsePrototypeId(`p${index}`.padEnd(12, "a"))),
      ),
      Array.from({ length: 101 }, () => january),
    );
    for (let index = 0; index < 100; index += 1) {
      await createAs(owner, "Hero v2");
    }

    const result = await createAs(owner, "Pricing table");

    expect(result).toEqual({ ok: false, error: "too-many-prototypes" });
    expect(await createAs(member, "Pricing table")).toEqual(notFound);
    expect(unwrap(await listAs(owner))).toHaveLength(100);
  });
});

describe("ViewSpace", () => {
  test.each([
    { gone: "spaces", findBySlugs: async () => [] },
    { gone: "access", find: async () => undefined },
  ])(
    "reads a space whose $gone are gone by the time it looks as a missing space",
    async ({ gone: _, ...removed }) => {
      const store = inMemoryStore({
        spaces: [{ space: landing, access: foundSpaceAccess(owner) }],
      });
      const view = viewSpace({
        spaces: { ...store.spaces, ...removed },
        access: { ...store.access, ...removed },
        prototypes: store.prototypes,
        versions: store.versions,
        journal: store.journal,
      });

      expect(await view.execute({ actor: owner, space: landing.slug })).toEqual(
        notFound,
      );
    },
  );

  test("tells which version each prototype shows, or that it shows none", async () => {
    const store = inMemoryStore({
      spaces: [{ space: landing, access: foundSpaceAccess(owner) }],
      prototypes: [hero, pricing],
    });
    for (const number of [1, 2]) {
      await publishIn(store, hero.id, () => ({
        prototypeId: hero.id,
        number,
        files,
        createdAt: new Date(Date.UTC(2026, 1, number)),
        client: undefined,
      }));
    }

    expect(
      await viewSpace(store).execute({ actor: owner, space: landing.slug }),
    ).toStrictEqual({
      ok: true,
      value: {
        space: landing,
        owned: true,
        prototypes: [
          {
            ...hero,
            latest: {
              number: 2,
              createdAt: new Date(Date.UTC(2026, 1, 2)),
              pictured: false,
            },
          },
          { ...pricing, latest: undefined },
        ],
      },
    });
  });

  test("shows the space, and tells its owner alone that they own it", async () => {
    const { createAs, grant: share, viewAs } = setup();
    const hero = unwrap(await createAs(owner, "Hero"));
    await share.execute({
      actor: owner,
      space: landing.slug,
      email: guest,
      target: { scope: "prototype", prototypeId: hero.id },
    });

    expect(await viewAs(owner)).toEqual({
      ok: true,
      value: { space: landing, owned: true, prototypes: [hero] },
    });
    expect(await viewAs(member)).toEqual({
      ok: true,
      value: { space: landing, owned: false, prototypes: [hero] },
    });
    expect(await viewAs(guest)).toEqual({
      ok: true,
      value: { space: landing, owned: false, prototypes: [hero] },
    });
  });

  test("shows what was published last first, whenever it was added, and what never was after", async () => {
    const latest = { ...hero, id: thirdId };
    const store = inMemoryStore({
      spaces: [{ space: landing, access: foundSpaceAccess(owner) }],
      prototypes: [hero, pricing, latest],
    });
    for (const [{ id: prototypeId }, day] of [
      [pricing, 3],
      [latest, 9],
    ] as const) {
      await publishIn(store, prototypeId, () => ({
        prototypeId,
        number: 1,
        files,
        createdAt: new Date(Date.UTC(2026, 1, day)),
        client: undefined,
      }));
    }

    const seen = unwrap(
      await viewSpace(store).execute({ actor: owner, space: landing.slug }),
    );

    expect(seen.prototypes.map(({ id }) => id)).toEqual([
      latest.id,
      pricing.id,
      hero.id,
    ]);
  });

  test("shows a member every prototype of the space, newest first while nothing is published", async () => {
    const { createAs, listAs } = setup(
      [firstId, secondId, thirdId],
      [february, march, january],
    );
    const fromFebruary = unwrap(await createAs(owner, "Hero v2"));
    const fromMarch = unwrap(await createAs(owner, "Pricing table"));
    const fromJanuary = unwrap(await createAs(owner, "Footer"));

    expect(await listAs(member)).toEqual({
      ok: true,
      value: [fromMarch, fromFebruary, fromJanuary],
    });
  });

  test("orders prototypes created at the same instant by id", async () => {
    const { createAs, listAs } = setup([secondId, firstId], [january, january]);
    const second = unwrap(await createAs(owner, "Hero v2"));
    const first = unwrap(await createAs(owner, "Pricing table"));

    expect(await listAs(member)).toEqual({ ok: true, value: [first, second] });
  });

  test("shows someone shared one prototype only that prototype, which they can then open", async () => {
    const { createAs, listAs, grant: share, view } = setup();
    await createAs(owner, "Hero v2");
    const shared = unwrap(await createAs(owner, "Pricing table"));

    await share.execute({
      actor: owner,
      space: landing.slug,
      email: guest,
      target: { scope: "prototype", prototypeId: shared.id },
    });

    expect(await listAs(guest)).toEqual({ ok: true, value: [shared] });
    expect(await view.execute({ viewer: guest, prototypeId: shared.id })).toBe(
      true,
    );
  });

  test("shows a member an empty list when the space has no prototype", async () => {
    expect(await setup().listAs(member)).toEqual({ ok: true, value: [] });
  });

  test("refuses someone who can view nothing in the space, as a missing space", async () => {
    const { createAs, listAs } = setup();
    await createAs(owner, "Hero v2");

    expect(await listAs(stranger)).toEqual(notFound);
  });

  test("refuses a space that does not exist", async () => {
    expect(await setup().listAs(owner, missingSpace.slug)).toEqual(notFound);
  });
});
