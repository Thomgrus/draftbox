import { describe, expect, test } from "vitest";
import { prepareVersion } from "../../src/application/prepare-version.ts";
import { publishVersion } from "../../src/application/publish-version.ts";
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
  type SpaceSlug,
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
const clients = space("a1b2c3d4e5f6");
const missingSpace = space("zzzzzzzzzzzz");
const hero = prototypeOf("p1aaaaaaaaaa", landing);
const pricing = prototypeOf("p2aaaaaaaaaa", clients);
const orphan = prototypeOf("p3aaaaaaaaaa", missingSpace);
const gone = prototypeOf("p4aaaaaaaaaa", landing);

const page = { path: "index.html", hash: "a".repeat(64), size: 120 };
const style = { path: "css/site.css", hash: "b".repeat(64), size: 40 };
const site = [page, style];
const now = new Date("2026-03-01T00:00:00Z");

const notFound = { ok: false, error: "prototype-not-found" };
const filesMissing = { ok: false, error: "files-missing" };

function setup() {
  const store = inMemoryStore({
    spaces: [
      {
        space: landing,
        access: unwrap(
          grant(foundSpaceAccess(owner), owner, viewer, { scope: "space" }),
        ),
      },
      { space: clients, access: foundSpaceAccess(owner) },
    ],
    prototypes: [hero, pricing, orphan],
  });
  const prepare = prepareVersion({ ...store, clock: { now: () => now } });
  const publish = publishVersion({ ...store, clock: { now: () => now } });
  return {
    upload(prototype: Prototype, ...contents: readonly (typeof page)[]) {
      for (const content of contents) store.upload(prototype.id, content);
    },
    prepareAs: (actor: Email, prototype = hero, files = site) =>
      prepare.execute({ actor, prototypeId: prototype.id, files }),
    publishAs: (actor: Email, prototype = hero, files = site) =>
      publish.execute({ actor, prototypeId: prototype.id, files }),
  };
}

function content({ hash, size }: typeof page) {
  return { hash, size };
}

// What PrepareVersion says of a content the prototype does not hold. The
// store of these tests makes a target out of what it is for.
function toSend(file: typeof page, prototype = hero) {
  return {
    content: content(file),
    target: {
      url: `memory:${prototype.id}/${file.hash}/${file.size}`,
      method: "PUT",
      headers: {},
    },
  };
}

describe.each([
  ["PrepareVersion", "prepareAs"],
  ["PublishVersion", "publishAs"],
] as const)("%s", (_, useCase) => {
  test.each([
    ["a viewer of the space", viewer, hero],
    ["a prototype that does not exist", owner, gone],
    ["a prototype whose space is missing", owner, orphan],
  ])("refuses %s, as a missing prototype", async (_, actor, prototype) => {
    const { upload, ...useCases } = setup();
    upload(prototype, page, style);

    expect(await useCases[useCase](actor, prototype)).toEqual(notFound);
  });

  test.each([
    ["once the actor was known to own it", "access"],
    ["while the storage was asked for its files", "files"],
  ])(
    "refuses a prototype deleted %s, as a missing prototype",
    async (_, during) => {
      const store = inMemoryStore({
        spaces: [{ space: landing, access: foundSpaceAccess(owner) }],
        prototypes: [hero],
      });
      // Once the prototype is gone, the storage is not even asked: its
      // lacking the file would be told otherwise.
      if (during === "files") store.upload(hero.id, content(page));
      const deleted = () => store.prototypes.delete(hero.id, () => now);
      const deps = {
        ...store,
        access: {
          async find(slug: SpaceSlug) {
            const access = await store.access.find(slug);
            if (during === "access") await deleted();
            return access;
          },
        },
        files: {
          ...store.files,
          async missing(
            ...asked: Parameters<typeof store.files.missing>
          ): ReturnType<typeof store.files.missing> {
            const missing = await store.files.missing(...asked);
            if (during === "files") await deleted();
            return missing;
          },
        },
        clock: { now: () => now },
      };
      const useCases = {
        prepareAs: prepareVersion(deps),
        publishAs: publishVersion(deps),
      };

      const result = await useCases[useCase].execute({
        actor: owner,
        prototypeId: hero.id,
        files: [page],
      });

      // A version being prepared has claimed its contents by the time
      // the storage is asked: it goes on, and tells what it found.
      expect(result).toEqual(
        useCase === "prepareAs" && during === "files"
          ? { ok: true, value: [] }
          : notFound,
      );
    },
  );

  test("refuses files that do not make a version", async () => {
    const { upload, ...useCases } = setup();
    upload(hero, style);

    const result = await useCases[useCase](owner, hero, [style]);

    expect(result).toEqual({ ok: false, error: "missing-entry-page" });
  });
});

describe("PrepareVersion", () => {
  test("counts the time of its targets from before it looked for the prototype", async () => {
    const store = inMemoryStore({
      spaces: [{ space: landing, access: foundSpaceAccess(owner) }],
      prototypes: [hero],
    });
    const steps: unknown[] = [];
    const prepare = prepareVersion({
      ...store,
      prototypes: {
        findById(id) {
          steps.push("looked for");
          return store.prototypes.findById(id);
        },
      },
      files: {
        ...store.files,
        uploadTarget(prototypeId, content, from) {
          steps.push(from);
          return store.files.uploadTarget(prototypeId, content, from);
        },
      },
      clock: {
        now() {
          steps.push("clock read");
          return now;
        },
      },
    });

    await prepare.execute({
      actor: owner,
      prototypeId: hero.id,
      files: [page],
    });

    expect(steps).toEqual(["clock read", "looked for", now]);
  });

  test("asks for every content of a prototype that holds none", async () => {
    const { prepareAs } = setup();

    expect(await prepareAs(owner)).toEqual({
      ok: true,
      value: [toSend(page), toSend(style)],
    });
  });

  test("asks only for the contents the prototype does not hold", async () => {
    const { prepareAs, upload } = setup();
    upload(hero, page);

    expect(await prepareAs(owner)).toEqual({
      ok: true,
      value: [toSend(style)],
    });
  });

  test("asks once for a content that several paths share", async () => {
    const { prepareAs } = setup();

    const result = await prepareAs(owner, hero, [
      page,
      { ...page, path: "copy.html" },
    ]);

    expect(result).toEqual({ ok: true, value: [toSend(page)] });
  });

  test("still asks for a content that only a prototype of another space holds", async () => {
    const { prepareAs, upload } = setup();
    upload(pricing, page, style);

    expect(await prepareAs(owner)).toEqual({
      ok: true,
      value: [toSend(page), toSend(style)],
    });
  });

  test("still asks for a content uploaded with another size", async () => {
    const { prepareAs, upload } = setup();
    upload(hero, { ...page, size: page.size + 1 }, style);

    expect(await prepareAs(owner)).toEqual({
      ok: true,
      value: [toSend(page)],
    });
  });
});

describe("PublishVersion", () => {
  test("publishes the files as the prototype's first version", async () => {
    const { publishAs, upload } = setup();
    upload(hero, page, style);

    expect(await publishAs(owner)).toEqual({
      ok: true,
      value: {
        prototypeId: hero.id,
        number: 1,
        files: new Map([
          ["index.html", content(page)],
          ["css/site.css", content(style)],
        ]),
        createdAt: now,
      },
    });
  });

  test("numbers each prototype's versions from 1", async () => {
    const { publishAs, upload } = setup();
    upload(hero, page, style);
    upload(pricing, page, style);

    const numbers = [
      unwrap(await publishAs(owner, hero)).number,
      unwrap(await publishAs(owner, hero, [page])).number,
      unwrap(await publishAs(owner, pricing)).number,
    ];

    expect(numbers).toEqual([1, 2, 1]);
  });

  test("makes one version of a publication that is sent twice", async () => {
    const { publishAs, upload } = setup();
    upload(hero, page, style);
    const first = unwrap(await publishAs(owner));

    const again = unwrap(await publishAs(owner));
    const next = unwrap(await publishAs(owner, hero, [page]));

    expect(again).toEqual(first);
    expect(next.number).toBe(2);
  });

  test("refuses while a content is not uploaded, and publishes nothing", async () => {
    const { publishAs, upload } = setup();
    upload(hero, page);

    const refused = await publishAs(owner);
    upload(hero, style);
    const published = unwrap(await publishAs(owner));

    expect(refused).toEqual(filesMissing);
    expect(published.number).toBe(1);
  });

  test("refuses contents that only a prototype of another space holds", async () => {
    const { publishAs, upload } = setup();
    upload(pricing, page, style);

    expect(await publishAs(owner)).toEqual(filesMissing);
  });

  test("refuses a content uploaded with another size", async () => {
    const { publishAs, upload } = setup();
    upload(hero, { ...page, size: page.size + 1 }, style);

    expect(await publishAs(owner)).toEqual(filesMissing);
  });

  test("refuses a size declared below what was uploaded for the same hash", async () => {
    const { publishAs, upload } = setup();
    upload(hero, page);

    const result = await publishAs(owner, hero, [
      { ...page, size: 5 },
      { ...page, path: "copy.html" },
    ]);

    expect(result).toEqual(filesMissing);
  });
});
