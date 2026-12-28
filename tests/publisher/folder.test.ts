import fs from "node:fs";
import { symlink } from "node:fs/promises";
import { join, relative } from "node:path";
import { cwd } from "node:process";
import { expect, onTestFinished, test, vi } from "vitest";
import { LIMITS } from "../../src/domain/limits.ts";
import { siteAt } from "../../src/publisher/folder.ts";
import { unwrap } from "../unwrap.ts";
import { folderOf, link } from "./folder.ts";

const found = async (folder: string) => {
  const { site, left } = unwrap(await siteAt(folder));
  return { site: site.map(({ path }) => path).sort(), left: [...left].sort() };
};

test("reads every file of a folder, at any depth, byte for byte", async () => {
  const bytes = Uint8Array.from({ length: 256 }, (_, n) => n);
  const folder = await folderOf({
    "index.html": "<h1>Hero</h1>",
    "img/photos/hero.png": bytes,
  });

  const { site, left } = unwrap(await siteAt(folder));

  expect(left).toEqual([]);
  const read = new Map(site.map(({ path, bytes }) => [path, bytes]));
  expect([...read.keys()].sort()).toEqual([
    "img/photos/hero.png",
    "index.html",
  ]);
  expect(await read.get("index.html")?.text()).toBe("<h1>Hero</h1>");
  expect(await read.get("img/photos/hero.png")?.bytes()).toEqual(bytes);
});

test("leaves out what is hidden, and names it", async () => {
  const folder = await folderOf({
    "index.html": "",
    ".env": "SECRET=1",
    ".git/config": "",
    "img/.DS_Store": "",
    "img/hero.png": "",
    ".shown.html": link("index.html"),
  });

  expect(await found(folder)).toEqual({
    site: ["img/hero.png", "index.html"],
    left: [".env", ".git", ".shown.html", "img/.DS_Store"],
  });
});

test("follows a link to what the folder shows, and leaves out one that leads anywhere else", async () => {
  const outside = await folderOf({ "key.pem": "secret", "more/a.txt": "" });
  const folder = await folderOf({
    "index.html": link("pages/home.html"),
    "pages/home.html": "",
    "again/pages": link("../pages"),
    ".env": "SECRET=1",
    ".git/config": "",
    "out.pem": link(join(outside, "key.pem")),
    out: link(join(outside, "more")),
    "hidden.txt": link(".env"),
    "config.txt": link(".git/config"),
    git: link(".git"),
    "nowhere.txt": link("missing.txt"),
    itself: link("itself"),
    "round/up": link(".."),
    "round/here": link("."),
  });

  expect(await found(folder)).toEqual({
    site: ["again/pages/home.html", "index.html", "pages/home.html"],
    left: [
      ".env",
      ".git",
      "config.txt",
      "git",
      "hidden.txt",
      "itself",
      "nowhere.txt",
      "out",
      "out.pem",
      "round/here",
      "round/up",
    ],
  });
});

test("does not take a folder for inside when its name only starts the same", async () => {
  const both = await folderOf({
    "site/index.html": "",
    "site-private/key.pem": "secret",
    "site/key.pem": link("../site-private/key.pem"),
  });

  expect(await found(join(both, "site"))).toEqual({
    site: ["index.html"],
    left: ["key.pem"],
  });
});

test("takes a folder that is hidden itself, given by a link or from where the process is", async () => {
  const around = await folderOf({
    ".output/public/index.html": "",
    dist: link(".output/public"),
  });
  const hidden = join(around, ".output/public");
  const linked = relative(cwd(), join(around, "dist"));

  for (const folder of [hidden, linked, `${linked}/`]) {
    expect(await found(folder)).toEqual({ site: ["index.html"], left: [] });
  }
});

const TOO_MANY = { ok: false, error: "too-many-files" };
const numbered = <Held>(
  count: number,
  name: (n: number) => string,
  held: Held,
) =>
  Object.fromEntries(Array.from({ length: count }, (_, n) => [name(n), held]));

test("opens no more files than a version has, however many a folder holds", async () => {
  const opened = vi.spyOn(fs, "openAsBlob");
  onTestFinished(() => opened.mockRestore());
  const most = numbered(LIMITS.filesPerVersion, (n) => `${n % 9}/${n}.js`, "");
  const enough = await folderOf(most);
  const more = await folderOf({
    ...most,
    ...numbered(LIMITS.filesPerVersion, (n) => `more/${n}/a.js`, ""),
  });

  expect((await found(enough)).site).toHaveLength(LIMITS.filesPerVersion);
  opened.mockClear();
  expect(await siteAt(more)).toEqual(TOO_MANY);

  expect(opened).toHaveBeenCalledTimes(LIMITS.filesPerVersion);
});

// The packages of a workspace, each with a link to each other one: the
// paths there are more than a machine follows in a lifetime.
test.each([
  ["files", { "index.js": "" }],
  ["no file", {}],
])("ends on folders of %s that link to one another", async (_, held) => {
  const names = Array.from({ length: 12 }, (_, n) => `package-${n}`);
  const folder = await folderOf(
    Object.fromEntries(
      names.flatMap((name) => [
        ...Object.entries(held).map(([file, text]) => [
          `${name}/${file}`,
          text,
        ]),
        ...names.map((other) => [
          `${name}/modules/${other}`,
          link(`../../${other}`),
        ]),
      ]),
    ),
  );

  expect(await siteAt(folder)).toEqual(TOO_MANY);
});

test("looks at two thousand names, wherever links lead to them, and no more", async () => {
  // 40 names here, and the same 49 at the end of each.
  const folder = await folderOf({
    ...numbered(49, (n) => `a/${n}`, link("nowhere")),
    ...numbered(39, (n) => `to-${n}`, link("a")),
  });

  expect((await found(folder)).left).toHaveLength(1960);
  await symlink("nowhere", join(folder, "one-more"));
  expect(await siteAt(folder)).toEqual(TOO_MANY);
});

test("passes over twenty thousand hidden names beside those, and no more", async () => {
  // The same 500 at the end of each of 40 names.
  const folder = await folderOf({
    ...numbered(500, (n) => `a/.${n}`, ""),
    ...numbered(39, (n) => `to-${n}`, link("a")),
  });

  expect((await found(folder)).left).toHaveLength(20_000);
  await symlink("nowhere", join(folder, ".one-more"));
  expect(await siteAt(folder)).toEqual(TOO_MANY);
});

test("spells a path composed, whatever the system spells it", async () => {
  const folder = await folderOf({ "cafe\u0301.html": "" });

  expect((await found(folder)).site).toEqual(["caf\u00e9.html"]);
});

test("rejects what is no folder", async () => {
  const folder = await folderOf({ "index.html": "" });

  await expect(siteAt(join(folder, "missing"))).rejects.toMatchObject({
    code: "ENOENT",
  });
  await expect(siteAt(join(folder, "index.html"))).rejects.toMatchObject({
    code: "ENOTDIR",
  });
});
