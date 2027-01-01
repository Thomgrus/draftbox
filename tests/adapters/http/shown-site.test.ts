import { describe, expect, test } from "vitest";
import { shownSite } from "../../../src/adapters/http/shown-site.ts";
import type { Site } from "../../../src/application/ports/site.ts";
import { siteOf } from "../../../src/application/site-of.ts";
import { parseManifest } from "../../../src/domain/version.ts";
import { hero } from "../../contracts/store.ts";
import { unwrap } from "../../unwrap.ts";

const AT = "http://192.0.2.4:4000";
const TEXTS = new Map([
  ["a".repeat(64), "<h1>Hero</h1>"],
  ["b".repeat(64), "h1{}"],
]);
const entry = (path: string, letter: string) => {
  const hash = letter.repeat(64);
  return { path, hash, size: TEXTS.get(hash)?.length ?? 0 };
};
const files = unwrap(
  parseManifest([
    entry("index.html", "a"),
    entry("css/site.css", "b"),
    entry("é à/index.html", "a"),
  ]),
);
const site = siteOf(
  { read: async (_, { hash }) => new Blob([TEXTS.get(hash) ?? ""]).stream() },
  {
    prototypeId: hero.id,
    number: 1,
    files,
    createdAt: new Date(0),
    client: undefined,
  },
);

async function ask(path: string, init: RequestInit = {}, shown: Site = site) {
  const answer = await shownSite(shown)(new Request(`${AT}${path}`, init));
  return {
    status: answer.status,
    type: answer.headers.get("content-type"),
    location: answer.headers.get("location"),
    body: await answer.text(),
    headers: answer.headers,
  };
}

describe("a shown site", () => {
  test.each([
    ["/", "text/html; charset=utf-8", "<h1>Hero</h1>"],
    ["/?utm=1", "text/html; charset=utf-8", "<h1>Hero</h1>"],
    ["/css/site.css", "text/css; charset=utf-8", "h1{}"],
    ["/%C3%A9%20%C3%A0/", "text/html; charset=utf-8", "<h1>Hero</h1>"],
  ])("answers %s to whoever asks", async (path, type, body) => {
    expect(await ask(path)).toMatchObject({ status: 200, type, body });
  });

  test("answers as the address of a prototype does, headers and all", async () => {
    const { headers } = await ask("/");

    expect(headers.get("x-content-type-options")).toBe("nosniff");
    expect(headers.get("content-security-policy")).toBe(
      "frame-ancestors 'self'",
    );
  });

  test("sends a folder to its address with a slash", async () => {
    expect(await ask("/%C3%A9%20%C3%A0?a=1")).toMatchObject({
      status: 302,
      location: "/%C3%A9%20%C3%A0/?a=1",
    });
  });

  test("tells of a file without its content when asked for no more", async () => {
    const asked = await ask("/", { method: "HEAD" });

    expect(asked).toMatchObject({ status: 200, body: "" });
    expect(asked.headers.get("content-length")).toBe("13");
  });

  test.each([
    ["GET", "/missing.js"],
    ["GET", "/%E0%A4%A"],
    ["POST", "/"],
    ["PUT", "/css/site.css"],
  ])("has nothing for %s %s", async (method, path) => {
    expect(await ask(path, { method })).toMatchObject({
      status: 404,
      body: "",
    });
  });

  test("says that it failed, and nothing more, when the site does not answer", async () => {
    const failing: Site = () => Promise.reject(new Error("css/site.css"));

    expect(await ask("/", {}, failing)).toMatchObject({
      status: 500,
      body: "",
    });
  });
});
