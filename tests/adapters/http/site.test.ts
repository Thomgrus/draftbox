import { describe, expect, test } from "vitest";
import { prototypeSite } from "../../../src/adapters/http/site.ts";
import { servePrototypeFile } from "../../../src/application/serve-prototype-file.ts";
import { foundSpaceAccess } from "../../../src/domain/access.ts";
import { parseEmail } from "../../../src/domain/email.ts";
import { parseManifest, versionAfter } from "../../../src/domain/version.ts";
import { inMemoryStore } from "../../application/in-memory-store.ts";
import { hero, landing, owner } from "../../contracts/store.ts";
import { unwrap } from "../../unwrap.ts";

const DOMAIN = "draftbox.example";
const SITE = `https://${hero.id}.${DOMAIN}`;
const stranger = "stranger@example.com";

const HOME = "<h1>Hero</h1>";
const STYLE = "h1 { color: red }";
const home = { path: "index.html", hash: "a".repeat(64), size: HOME.length };
const style = {
  path: "styles/café.css",
  hash: "b".repeat(64),
  size: STYLE.length,
};
const summer = { path: "été 2026/index.html", hash: "c".repeat(64), size: 9 };
const ETAG = `"${home.hash}"`;

type Call = {
  readonly as?: string | null;
  readonly method?: string;
  readonly headers?: Record<string, string>;
};

type Overrides = Partial<Parameters<typeof prototypeSite>[0]>;

async function setup(overrides: Overrides = {}) {
  const store = inMemoryStore({
    spaces: [{ space: landing, access: foundSpaceAccess(owner) }],
    prototypes: [hero],
  });
  await store.versions.publish(hero.id, (latest) =>
    versionAfter(latest, {
      prototypeId: hero.id,
      files: unwrap(parseManifest([home, style, summer])),
      createdAt: new Date("2026-03-01T00:00:00Z"),
    }),
  );
  const reported: unknown[] = [];
  const site = prototypeSite({
    servePrototypeFile: servePrototypeFile(store),
    // The session of these tests is a header that names who asks.
    authenticate: async (request) => {
      const parsed = parseEmail(request.headers.get("x-actor") ?? "");
      return parsed.ok ? parsed.value : undefined;
    },
    domain: DOMAIN,
    report: (error) => reported.push(error),
    ...overrides,
  });
  function get(url: string, options: Call = {}) {
    const { as = owner, method = "GET", headers = {} } = options;
    return site(
      new Request(url, {
        method,
        headers: { ...(as === null ? {} : { "x-actor": as }), ...headers },
      }),
    );
  }
  // Stands for the browser having sent the contents to storage. A test that
  // skips it shows that an answer reads no bytes.
  function upload() {
    const encoder = new TextEncoder();
    store.upload(hero.id, home, encoder.encode(HOME));
    store.upload(hero.id, style, encoder.encode(STYLE));
  }
  return { get, upload, reported };
}

describe("a prototype's site", () => {
  test("shows the entry page at the root of the prototype's subdomain", async () => {
    const { get, upload } = await setup();
    upload();

    const response = await get(`${SITE}/`);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe(HOME);
    expect(Object.fromEntries(response.headers)).toEqual({
      "content-type": "text/html; charset=utf-8",
      "content-length": String(HOME.length),
      etag: ETAG,
      "cache-control": "private, no-cache",
      "x-content-type-options": "nosniff",
      "cross-origin-resource-policy": "same-origin",
      "referrer-policy": "same-origin",
    });
  });

  test("serves a file whose name the URL had to encode", async () => {
    const { get, upload } = await setup();
    upload();

    const response = await get(`${SITE}/styles/caf%C3%A9.css`);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe(STYLE);
    expect(response.headers.get("content-type")).toBe(
      "text/css; charset=utf-8",
    );
  });

  test("answers HEAD with the headers of the file and reads no bytes", async () => {
    const { get, reported } = await setup();

    const response = await get(`${SITE}/`, { method: "HEAD" });

    expect(response.status).toBe(200);
    expect(response.body).toBeNull();
    expect(response.headers.get("content-length")).toBe(String(HOME.length));
    expect(response.headers.get("etag")).toBe(ETAG);
    expect(reported).toEqual([]);
  });

  test.each([
    ["the tag of the file", ETAG],
    ["its weak form", `W/${ETAG}`],
    ["a list that has it", `"other", ${ETAG}`],
    ["a star", "*"],
  ])(
    "answers not modified to a browser that sends %s, and reads no bytes",
    async (_, known) => {
      const { get, reported } = await setup();

      const response = await get(`${SITE}/`, {
        headers: { "if-none-match": known },
      });

      expect(response.status).toBe(304);
      expect(response.body).toBeNull();
      expect(response.headers.get("etag")).toBe(ETAG);
      expect(response.headers.get("cache-control")).toBe("private, no-cache");
      expect(reported).toEqual([]);
    },
  );

  test("sends the file to a browser that has another content", async () => {
    const { get, upload } = await setup();
    upload();

    const response = await get(`${SITE}/`, {
      headers: { "if-none-match": `"${style.hash}"` },
    });

    expect(response.status).toBe(200);
    expect(await response.text()).toBe(HOME);
  });

  test("sends a directory asked for without its final slash to the slash, keeping the query", async () => {
    const { get } = await setup();

    const response = await get(`${SITE}/%C3%A9t%C3%A9%202026?tab=2`);

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "/%C3%A9t%C3%A9%202026/?tab=2",
    );
    expect(response.headers.get("cache-control")).toBe("private, no-cache");
  });

  test.each([
    ["a path with no file", `${SITE}/missing.js`],
    ["a path that is not valid encoding", `${SITE}/%E0%A4%A`],
    [
      "a path that would redirect to another host",
      `${SITE}//%C3%A9t%C3%A9%202026`,
    ],
    ["the domain itself", `https://${DOMAIN}/`],
    ["a subdomain that is no prototype id", `https://www.${DOMAIN}/`],
    [
      "a prototype id under another domain",
      `https://${hero.id}.draftbox.invalid/`,
    ],
    ["a domain that only ends like ours", `https://${hero.id}.x${DOMAIN}/`],
    ["a prototype that does not exist", `https://p9aaaaaaaaaa.${DOMAIN}/`],
  ])("answers %s with not found", async (_, url) => {
    const { get, upload } = await setup();
    upload();

    const response = await get(url);

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });

  test("answers not found to someone who may not view the prototype, even with the tag of the file", async () => {
    const { get, upload } = await setup();
    upload();

    const response = await get(`${SITE}/`, {
      as: stranger,
      headers: { "if-none-match": ETAG },
    });

    expect(response.status).toBe(404);
  });

  test("answers not found on a host that is no prototype, session or not", async () => {
    const { get } = await setup();

    const response = await get(`https://www.${DOMAIN}/`, { as: null });

    expect(response.status).toBe(404);
  });

  test("refuses a request that carries no session", async () => {
    const { get, upload } = await setup();
    upload();

    const response = await get(`${SITE}/`, { as: null });

    expect(response.status).toBe(401);
    expect(await response.text()).toBe("");
  });

  test("refuses a method that does not read, without asking who sends it", async () => {
    let asked = 0;
    const { get } = await setup({
      authenticate: async () => {
        asked += 1;
        return owner;
      },
    });

    const response = await get(`${SITE}/`, { method: "POST" });

    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, HEAD");
    expect(asked).toBe(0);
  });

  test("reports a file whose bytes storage does not have and answers with an error", async () => {
    const { get, reported } = await setup();

    const response = await get(`${SITE}/`);

    expect(response.status).toBe(500);
    expect(await response.text()).toBe("");
    expect(reported).toEqual([new Error("content not held")]);
  });
});
