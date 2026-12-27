import * as fc from "fast-check";
import { expect, test } from "vitest";
import { siteIn } from "../../src/browser/site.ts";

const bytes = new Blob(["x"]);
const folder = (...paths: string[]) => paths.map((path) => ({ path, bytes }));
const paths = (site: ReturnType<typeof siteIn>) =>
  site?.map((file) => file.path);

test("the folder someone chose is the root of the site: its own name is in no path", () => {
  const site = siteIn(
    folder("landing/index.html", "landing/css/style.css", "landing/a/b/c.js"),
  );

  expect(paths(site)).toEqual(["index.html", "css/style.css", "a/b/c.js"]);
});

test("keeps the bytes of each file with its path", () => {
  const index = new Blob(["<h1>Hero</h1>"]);
  const style = new Blob(["h1 { color: teal; }"]);

  const site = siteIn([
    { path: "landing/index.html", bytes: index },
    { path: "landing/.DS_Store", bytes },
    { path: "landing/style.css", bytes: style },
  ]);

  expect(site).toEqual([
    { path: "index.html", bytes: index },
    { path: "style.css", bytes: style },
  ]);
  expect(site?.[0]?.bytes).toBe(index);
  expect(site?.[1]?.bytes).toBe(style);
});

test("leaves out what is hidden under a name that starts with a dot, file or folder, at any depth", () => {
  const site = siteIn(
    folder(
      "landing/index.html",
      "landing/.DS_Store",
      "landing/.git/config",
      "landing/.git/objects/ab/cdef",
      "landing/img/.thumbs/hero.png",
      "landing/img/hero.png",
      "landing/.env",
      // A dot elsewhere in a name hides nothing.
      "landing/notes.old/a.b.html",
    ),
  );

  expect(paths(site)).toEqual([
    "index.html",
    "img/hero.png",
    "notes.old/a.b.html",
  ]);
});

test("takes a folder whose own name starts with a dot: the name is in no path", () => {
  expect(paths(siteIn(folder(".site/index.html", ".site/.env")))).toEqual([
    "index.html",
  ]);
});

test("spells a path the one way an address is spelled, composed, whatever the system it comes from", () => {
  // As macOS spells é: an e, then the accent.
  const decomposed = "landing/cafe\u0301/re\u0301sume\u0301.html";

  expect(paths(siteIn(folder(decomposed)))).toEqual(["café/résumé.html"]);
});

test("makes no site of no file", () => {
  expect(siteIn([])).toEqual([]);
});

test.each([
  ["with no path at all", [""]],
  ["by its name alone", ["index.html"]],
  ["among files that have a folder", ["landing/index.html", "style.css"]],
  ["hidden, with no folder", ["landing/index.html", ".env"]],
])(
  "makes no site when a file comes without the folder it is in: %s",
  (_, told) => {
    expect(siteIn(folder(...told))).toBeUndefined();
  },
);

const name = fc.oneof(
  fc.constantFrom("index.html", ".git", ".", "..", "a", "e\u0301", "é", ""),
  fc.string({ unit: "grapheme", maxLength: 5 }),
);
const chosen = fc.array(
  fc
    .array(name, { minLength: 1, maxLength: 4 })
    .map((names) => names.join("/")),
  { maxLength: 8 },
);

test("whatever the files: they make a site when each comes in a folder, and then a file is kept unless a name after the folder's starts with a dot, under its composed path from the folder", async () => {
  await fc.assert(
    fc.property(chosen, (told) => {
      const site = paths(siteIn(folder(...told)));

      if (told.some((path) => !path.includes("/"))) {
        expect(site).toBeUndefined();
        return;
      }
      // Hidden: a dot right after a slash. From the folder: after the
      // first slash.
      const kept = told.filter((path) => !path.includes("/."));
      expect(site).toEqual(
        kept.map((path) => path.normalize("NFC").replace(/^[^/]*\//, "")),
      );
    }),
  );
});
