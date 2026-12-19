import { describe, expect, test } from "vitest";
import { serve } from "../../src/domain/serving.ts";
import { parseManifest } from "../../src/domain/version.ts";
import { unwrap } from "../unwrap.ts";

const hashes = {
  home: "a".repeat(64),
  docs: "b".repeat(64),
  style: "c".repeat(64),
  accented: "d".repeat(64),
};

const site = unwrap(
  parseManifest([
    { path: "index.html", hash: hashes.home, size: 120 },
    { path: "docs/index.html", hash: hashes.docs, size: 80 },
    { path: "css/site.css", hash: hashes.style, size: 40 },
    { path: "pr\u00e9sentation.html", hash: hashes.accented, size: 60 },
  ]),
);

const html = "text/html; charset=utf-8";

describe("serve", () => {
  test.each([
    ["the root", "", hashes.home, 120, html],
    ["a directory", "docs/", hashes.docs, 80, html],
    ["a file", "css/site.css", hashes.style, 40, "text/css; charset=utf-8"],
    [
      "a path spelled with decomposed accents",
      "pre\u0301sentation.html",
      hashes.accented,
      60,
      html,
    ],
  ])("answers %s with its file", (_, requested, hash, size, contentType) => {
    expect(serve(site, requested)).toEqual({
      kind: "file",
      file: { hash, size },
      contentType,
    });
  });

  test("sends a directory asked for without its final slash to the slash", () => {
    expect(serve(site, "docs")).toEqual({ kind: "redirect", to: "docs/" });
  });

  test.each([
    ["a file that is not in the version", "js/app.js"],
    ["a directory with no index.html", "css/"],
    ["a directory with no index.html, without its final slash", "css"],
    ["a path that leaves the prototype", "../index.html"],
    ["a file asked for as a directory", "css/site.css/"],
  ])("answers nothing for %s", (_, requested) => {
    expect(serve(site, requested)).toBeUndefined();
  });

  test.each([
    ["page.html", "text/html; charset=utf-8"],
    ["page.htm", "text/html; charset=utf-8"],
    ["site.css", "text/css; charset=utf-8"],
    ["app.js", "text/javascript; charset=utf-8"],
    ["app.mjs", "text/javascript; charset=utf-8"],
    ["data.json", "application/json; charset=utf-8"],
    ["app.js.map", "application/json; charset=utf-8"],
    ["site.webmanifest", "application/manifest+json; charset=utf-8"],
    ["feed.xml", "application/xml; charset=utf-8"],
    ["robots.txt", "text/plain; charset=utf-8"],
    ["logo.svg", "image/svg+xml"],
    ["photo.png", "image/png"],
    ["photo.jpg", "image/jpeg"],
    ["photo.jpeg", "image/jpeg"],
    ["anim.gif", "image/gif"],
    ["photo.webp", "image/webp"],
    ["photo.avif", "image/avif"],
    ["favicon.ico", "image/x-icon"],
    ["font.woff", "font/woff"],
    ["font.woff2", "font/woff2"],
    ["font.ttf", "font/ttf"],
    ["font.otf", "font/otf"],
    ["brochure.pdf", "application/pdf"],
    ["demo.mp4", "video/mp4"],
    ["demo.webm", "video/webm"],
    ["jingle.mp3", "audio/mpeg"],
    ["module.wasm", "application/wasm"],
    ["PHOTO.PNG", "image/png"],
    ["archive.zip", "application/octet-stream"],
    ["LICENSE", "application/octet-stream"],
    ["v1.png/readme", "application/octet-stream"],
  ])("serves assets/%s as %s", (path, contentType) => {
    const files = unwrap(
      parseManifest([
        { path: "index.html", hash: hashes.home, size: 1 },
        { path: `assets/${path}`, hash: hashes.style, size: 1 },
      ]),
    );

    expect(serve(files, `assets/${path}`)).toMatchObject({ contentType });
  });

  test("does not take a file's whole name for its extension", () => {
    const files = unwrap(
      parseManifest([
        { path: "index.html", hash: hashes.home, size: 1 },
        { path: "txt", hash: hashes.style, size: 1 },
      ]),
    );

    expect(serve(files, "txt")).toMatchObject({
      contentType: "application/octet-stream",
    });
  });
});
