import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { servePrototypeFile } from "../../src/application/serve-prototype-file.ts";
import { foundSpaceAccess, grant } from "../../src/domain/access.ts";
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
import { parseManifest, versionAfter } from "../../src/domain/version.ts";
import { publishIn } from "../contracts/store.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const owner = unwrap(parseEmail("owner@example.com"));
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
const missingSpace = space("zzzzzzzzzzzz");
const hero = prototypeOf("p1aaaaaaaaaa", landing);
const empty = prototypeOf("p2aaaaaaaaaa", landing);
const orphan = prototypeOf("p3aaaaaaaaaa", missingSpace);
const gone = prototypeOf("p4aaaaaaaaaa", landing);

const home = { path: "index.html", hash: "a".repeat(64), size: 120 };
const docs = { path: "docs/index.html", hash: "b".repeat(64), size: 13 };

async function setup() {
  const store = inMemoryStore({
    spaces: [{ space: landing, access: foundSpaceAccess(owner) }],
    prototypes: [hero, empty, orphan],
  });
  for (const prototype of [hero, orphan]) {
    await publishIn(store, prototype.id, (latest) =>
      versionAfter(latest, {
        prototypeId: prototype.id,
        files: unwrap(parseManifest([home, docs])),
        createdAt: new Date("2026-03-01T00:00:00Z"),
        client: undefined,
      }),
    );
  }
  const page = new TextEncoder().encode("<h1>Docs</h1>");
  store.upload(hero.id, { hash: docs.hash, size: page.length }, page);
  const serve = servePrototypeFile(store);
  return (viewer: typeof owner, prototype: Prototype, path: string) =>
    serve.execute({
      visitor: { kind: "person", email: viewer },
      prototypeId: prototype.id,
      path,
    });
}

const viewer = unwrap(parseEmail("viewer@example.com"));
const guest = unwrap(parseEmail("guest@example.com"));
const since = new Date("2026-03-02T00:00:00Z");

// Who may come, and whether they were invited to hero.
const VISITORS = [
  { visitor: { kind: "person", email: owner }, invited: true },
  { visitor: { kind: "person", email: viewer }, invited: true },
  { visitor: { kind: "person", email: guest }, invited: true },
  { visitor: { kind: "person", email: stranger }, invited: false },
  { visitor: { kind: "anyone" }, invited: false },
] as const;

const shared = unwrap(
  grant(
    unwrap(grant(foundSpaceAccess(owner), owner, viewer, { scope: "space" })),
    owner,
    guest,
    { scope: "prototype", prototypeId: hero.id },
  ),
);

describe("ServePrototypeFile", () => {
  test("answers someone who may view the prototype with the file", async () => {
    const open = await setup();

    expect(await open(owner, hero, "")).toMatchObject({
      ok: true,
      value: {
        kind: "file",
        file: { hash: home.hash, size: home.size },
        contentType: "text/html; charset=utf-8",
      },
    });
  });

  test("hands over the bytes of the file when asked for them", async () => {
    const open = await setup();

    const served = unwrap(await open(owner, hero, "docs/"));
    const bytes =
      served.kind === "file"
        ? await new Response(await served.content()).text()
        : undefined;

    expect(bytes).toBe("<h1>Docs</h1>");
  });

  test("sends a directory asked for without its final slash to the slash", async () => {
    const open = await setup();

    expect(await open(owner, hero, "docs")).toEqual({
      ok: true,
      value: { kind: "redirect", to: "docs/" },
    });
  });

  test.each([
    ["someone who may not view the prototype", stranger, hero],
    ["someone who may not view it, with no version", stranger, empty],
    ["someone when it does not exist", stranger, gone],
    ["an owner when it does not exist", owner, gone],
    ["an owner when its space is missing", owner, orphan],
  ])("finds no prototype for %s, whatever the path", async (_, viewer, at) => {
    const open = await setup();

    const answers = [
      await open(viewer, at, ""),
      await open(viewer, at, "js/app.js"),
    ];

    const none = { ok: false, error: "prototype-not-found" };
    expect(answers).toEqual([none, none]);
  });

  test.each([
    ["the prototype has no version", empty, ""],
    ["no file is at the path", hero, "js/app.js"],
  ])("tells who may view it that %s", async (_, prototype, path) => {
    const open = await setup();

    expect(await open(owner, prototype, path)).toEqual({
      ok: false,
      error: "file-not-found",
    });
  });

  test("opens a prototype to who was invited and, while it is public where that is let, to anyone, and tells the journal of who it refuses alone", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...VISITORS),
        fc.constantFrom({ kind: "invited" }, { kind: "anyone", since }),
        fc.boolean(),
        async ({ visitor, invited }, openTo, publicLinks) => {
          const store = inMemoryStore({
            spaces: [{ space: landing, access: shared }],
            prototypes: [{ ...hero, openTo }],
          });

          const served = await servePrototypeFile({
            ...store,
            publicLinks,
          }).execute({ visitor, prototypeId: hero.id, path: "" });

          const opens = invited || (publicLinks && openTo.kind === "anyone");
          expect(served).toEqual({
            ok: false,
            error: opens ? "file-not-found" : "prototype-not-found",
          });
          const refused = opens || visitor.kind === "anyone" ? 0 : 1;
          expect(store.events).toHaveLength(refused);
        },
      ),
    );
  });

  test("looks no further for who did not sign in than whether the prototype is public", async () => {
    const asked: string[] = [];
    const never = async (): Promise<never> => {
      throw new Error("looked further");
    };
    const store = inMemoryStore({
      spaces: [{ space: landing, access: shared }],
      prototypes: [hero],
    });
    const serve = servePrototypeFile({
      ...store,
      prototypes: {
        findById(id) {
          asked.push(id);
          return store.prototypes.findById(id);
        },
      },
      access: { find: never },
      versions: { latest: never },
    });
    const open = (prototypeId: typeof hero.id) =>
      serve.execute({ visitor: { kind: "anyone" }, prototypeId, path: "" });

    expect(await open(hero.id)).toEqual(await open(gone.id));
    expect(asked).toEqual([hero.id, gone.id]);
  });
});
