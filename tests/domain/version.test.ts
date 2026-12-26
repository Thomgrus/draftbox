import { describe, expect, test } from "vitest";
import { parsePrototypeId } from "../../src/domain/prototype.ts";
import {
  contentsOf,
  manifestOf,
  parseContentHash,
  parseManifest,
  summaryOf,
  versionAfter,
} from "../../src/domain/version.ts";
import { unwrap } from "../unwrap.ts";

const hashA = "a".repeat(64);
const hashB = "b".repeat(64);
const megabyte = 1024 * 1024;

function file(path: string, size = 10, hash = hashA) {
  return { path, hash, size };
}

describe("parseContentHash", () => {
  test("accepts 64 lowercase hexadecimal characters", () => {
    const hash = `0123456789abcdef${"0".repeat(48)}`;

    expect(parseContentHash(hash)).toEqual({ ok: true, value: hash });
  });

  test.each([
    ["fewer than 64 characters", "a".repeat(63)],
    ["more than 64 characters", "a".repeat(65)],
    ["uppercase hexadecimal", "A".repeat(64)],
    ["a character that is not hexadecimal", "g".repeat(64)],
  ])("rejects %s", (_, input) => {
    expect(parseContentHash(input)).toEqual({
      ok: false,
      error: "invalid-content-hash",
    });
  });
});

describe("parseManifest", () => {
  test("keeps each file's hash and size under its path", () => {
    const manifest = unwrap(
      parseManifest([
        file("index.html", 120, hashA),
        file("css/site.css", 0, hashB),
      ]),
    );

    expect([...manifest]).toEqual([
      ["index.html", { hash: hashA, size: 120 }],
      ["css/site.css", { hash: hashB, size: 0 }],
    ]);
  });

  test("accepts 200 files of 4 MB at most that add up to 20 MB", () => {
    const large = ["index.html", "a.bin", "b.bin", "c.bin", "d.bin"].map(
      (path) => file(path, 4 * megabyte),
    );
    const empty = Array.from({ length: 195 }, (_, i) => file(`${i}.txt`, 0));

    expect(parseManifest([...large, ...empty]).ok).toBe(true);
  });

  test.each([
    [
      "more than 200 files",
      Array.from({ length: 201 }, (_, i) => file(`${i}.html`)),
      "too-many-files",
    ],
    [
      "a path that leaves the prototype",
      [file("index.html"), file("../secret.txt")],
      "invalid-prototype-file-path",
    ],
    [
      "a hash that is not a SHA-256",
      [file("index.html", 10, "abc")],
      "invalid-content-hash",
    ],
    ["a negative size", [file("index.html", -1)], "invalid-file-size"],
    ["a fractional size", [file("index.html", 1.5)], "invalid-file-size"],
    [
      "a file over 4 MB",
      [file("index.html", 4 * megabyte + 1)],
      "file-too-large",
    ],
    [
      "the same path twice",
      [file("index.html"), file("index.html")],
      "duplicate-file-path",
    ],
    [
      "files that add up to more than 20 MB",
      [
        ...["index.html", "a.bin", "b.bin", "c.bin", "d.bin"].map((path) =>
          file(path, 4 * megabyte),
        ),
        file("one-byte-too-many.bin", 1),
      ],
      "version-too-large",
    ],
    [
      "no index.html at the root",
      [file("pages/index.html")],
      "missing-entry-page",
    ],
    ["no file at all", [], "missing-entry-page"],
  ])("rejects %s", (_, entries, error) => {
    expect(parseManifest(entries)).toEqual({ ok: false, error });
  });
});

describe("manifestOf", () => {
  test("reads back files that are over the limits of a new version", () => {
    const stored = Array.from({ length: 201 }, (_, i) =>
      file(i === 0 ? "index.html" : `${i}.bin`, 5 * megabyte),
    );

    expect(unwrap(manifestOf(stored)).size).toBe(201);
  });

  test("refuses files that make no manifest", () => {
    expect(manifestOf([file("about.html")])).toEqual({
      ok: false,
      error: "missing-entry-page",
    });
  });
});

describe("contentsOf", () => {
  test("lists a content once when several paths share it", () => {
    const manifest = unwrap(
      parseManifest([
        file("index.html", 10, hashA),
        file("copy.html", 10, hashA),
        file("css/site.css", 20, hashB),
      ]),
    );

    expect(contentsOf(manifest)).toEqual([
      { hash: hashA, size: 10 },
      { hash: hashB, size: 20 },
    ]);
  });

  test("keeps apart one hash declared with two sizes", () => {
    const manifest = unwrap(
      parseManifest([
        file("index.html", 5, hashA),
        file("copy.html", 10, hashA),
      ]),
    );

    expect(contentsOf(manifest)).toEqual([
      { hash: hashA, size: 5 },
      { hash: hashA, size: 10 },
    ]);
  });
});

describe("versionAfter", () => {
  const prototypeId = unwrap(parsePrototypeId("p1aaaaaaaaaa"));
  const january = new Date("2026-01-10T00:00:00Z");
  const february = new Date("2026-02-10T00:00:00Z");
  const site = [file("index.html", 10, hashA), file("css/site.css", 20, hashB)];

  function publication(entries: typeof site, createdAt: Date) {
    return { prototypeId, files: unwrap(parseManifest(entries)), createdAt };
  }

  const first = versionAfter(undefined, publication(site, january));

  test("makes a prototype's first publication its version 1", () => {
    expect(first).toEqual({ ...publication(site, january), number: 1 });
  });

  test.each([
    ["one more file", [...site, file("js/app.js")]],
    ["one file fewer", [file("index.html", 10, hashA)]],
    [
      "a file under another path",
      [file("index.html", 10, hashA), file("css/main.css", 20, hashB)],
    ],
    [
      "a file with another content",
      [file("index.html", 10, hashA), file("css/site.css", 20, hashA)],
    ],
    [
      "a file with another size",
      [file("index.html", 10, hashA), file("css/site.css", 21, hashB)],
    ],
  ])("numbers a publication with %s one above the latest", (_, entries) => {
    expect(versionAfter(first, publication(entries, february))).toEqual({
      ...publication(entries, february),
      number: 2,
    });
  });

  test("answers a publication of the latest version's files with that version", () => {
    const sameFilesInAnotherOrder = [...site].reverse();

    expect(
      versionAfter(first, publication(sameFilesInAnotherOrder, february)),
    ).toBe(first);
  });
});

describe("summaryOf", () => {
  test("tells how many files a version has and how many bytes they take together", () => {
    const createdAt = new Date("2026-03-01T00:00:00Z");
    const files = unwrap(
      parseManifest([
        file("index.html", 120),
        file("css/site.css", 0, hashB),
        file("img/hero.png", 3 * megabyte, hashB),
      ]),
    );
    const prototypeId = unwrap(parsePrototypeId("p1aaaaaaaaaa"));

    expect(summaryOf({ prototypeId, number: 7, files, createdAt })).toEqual({
      number: 7,
      createdAt,
      files: 3,
      size: 3 * megabyte + 120,
    });
  });
});
