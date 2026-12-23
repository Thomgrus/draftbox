import { describe, expect, test } from "vitest";
import { prototypeSite } from "../../../src/adapters/http/site.ts";
import { systemClock } from "../../../src/adapters/system/clock.ts";
import { servePrototypeFile } from "../../../src/application/serve-prototype-file.ts";
import { foundSpaceAccess } from "../../../src/domain/access.ts";
import { parseManifest, versionAfter } from "../../../src/domain/version.ts";
import { inMemoryStore } from "../../application/in-memory-store.ts";
import { hero, landing, owner, pricing } from "../../contracts/store.ts";
import { signIn } from "../../signed-in.ts";
import { unwrap } from "../../unwrap.ts";
import { PROTOTYPE_HEADERS } from "./expected-headers.ts";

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
    prototypes: [hero, pricing],
  });
  await store.versions.publish(hero.id, (latest) =>
    versionAfter(latest, {
      prototypeId: hero.id,
      files: unwrap(parseManifest([home, style, summer])),
      createdAt: new Date("2026-03-01T00:00:00Z"),
    }),
  );
  const reported: unknown[] = [];
  const session = signIn(store, systemClock);
  const site = prototypeSite({
    servePrototypeFile: servePrototypeFile(store),
    resolvePrototypeSession: session.resolvePrototypeSession,
    domain: DOMAIN,
    report: (error) => reported.push(error),
    ...overrides,
  });
  async function get(url: string, options: Call = {}) {
    const { as = owner, method = "GET", headers = {} } = options;
    const cookie =
      as === null ? {} : { cookie: await session.cookieAt(hero.id, as) };
    return site(
      new Request(url, { method, headers: { ...cookie, ...headers } }),
    );
  }
  // Stands for the browser having sent the contents to storage. A test that
  // skips it shows that an answer reads no bytes.
  function upload() {
    const encoder = new TextEncoder();
    store.upload(hero.id, home, encoder.encode(HOME));
    store.upload(hero.id, style, encoder.encode(STYLE));
  }
  return { get, upload, reported, session };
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
      ...PROTOTYPE_HEADERS,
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
  ])("answers %s with not found", async (_, url) => {
    const { get, upload } = await setup();
    upload();

    const response = await get(url);

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });

  test.each([
    ["no session", null],
    ["the session of another prototype", owner],
  ])(
    "does not tell a prototype that does not exist from one that does, to a request that carries %s",
    async (_, as) => {
      const { get } = await setup();
      const told = async (response: Response) => ({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: await response.text(),
      });

      const missing = await get(`https://p9aaaaaaaaaa.${DOMAIN}/`, { as });
      const there = await get(`https://${pricing.id}.${DOMAIN}/`, { as });

      expect(await told(missing)).toEqual(await told(there));
      expect(missing.status).toBe(401);
    },
  );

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

  test.each<[string, (session: ReturnType<typeof signIn>) => Promise<string>]>([
    ["the application", (session) => session.cookie(owner)],
    ["another prototype", (session) => session.cookieAt(pricing.id, owner)],
    [
      "the application, under the name of this one",
      async (session) =>
        (await session.cookie(owner)).replace(
          "__Host-session=",
          "__Host-prototype-session=",
        ),
    ],
  ])("refuses a request that carries the session of %s", async (_, held) => {
    const { get, upload, session } = await setup();
    upload();

    const response = await get(`${SITE}/`, {
      as: null,
      headers: { cookie: await held(session) },
    });

    expect(response.status).toBe(401);
  });

  test("refuses a method that does not read, without asking who sends it", async () => {
    let asked = 0;
    const { get } = await setup({
      resolvePrototypeSession: {
        async execute() {
          asked += 1;
          return owner;
        },
      },
    });

    const response = await get(`${SITE}/`, { method: "POST" });

    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, HEAD");
    expect(asked).toBe(0);
  });

  test.each([
    ["no session", { as: null }, 401],
    ["a method that does not read", { method: "POST" }, 405],
    ["a file that is not there", {}, 404],
    ["a worker to install", { headers: { "service-worker": "script" } }, 403],
  ])(
    "tells a browser all it tells with a file when it refuses %s",
    async (_, call, status) => {
      const { get } = await setup();

      const response = await get(`${SITE}/nothing.html`, call);

      expect(response.status).toBe(status);
      expect(Object.fromEntries(response.headers)).toMatchObject(
        PROTOTYPE_HEADERS,
      );
    },
  );

  test("installs no worker, and still serves the same file as a script", async () => {
    const { get, upload } = await setup();
    upload();
    const url = `${SITE}/styles/caf%C3%A9.css`;

    const worker = await get(url, { headers: { "service-worker": "script" } });
    const script = await get(url);

    expect(worker.status).toBe(403);
    expect(await worker.text()).toBe("");
    expect(script.status).toBe(200);
  });

  test.each([
    ["its own pages", { "sec-fetch-site": "same-origin" }],
    ["someone who typed the address", { "sec-fetch-site": "none" }],
    [
      "a link on another site",
      { "sec-fetch-site": "cross-site", "sec-fetch-dest": "document" },
    ],
    [
      "a link on another prototype",
      { "sec-fetch-site": "same-site", "sec-fetch-dest": "document" },
    ],
  ])("serves a file asked for by %s", async (_, headers) => {
    const { get, upload } = await setup();
    upload();

    const response = await get(`${SITE}/`, { headers });

    expect(response.status).toBe(200);
  });

  test.each([
    ["an image", "cross-site", { "sec-fetch-dest": "image" }],
    ["a script", "same-site", { "sec-fetch-dest": "script" }],
    ["a frame", "cross-site", { "sec-fetch-dest": "iframe" }],
    ["nothing it names", "cross-site", {}],
  ])(
    "refuses a page elsewhere that loads a file as %s, without asking who views",
    async (_, from, dest) => {
      let asked = 0;
      const { get, upload } = await setup({
        resolvePrototypeSession: {
          async execute() {
            asked += 1;
            return owner;
          },
        },
      });
      upload();

      const response = await get(`${SITE}/`, {
        headers: { "sec-fetch-site": from, ...dest },
      });

      expect(response.status).toBe(403);
      expect(await response.text()).toBe("");
      expect(asked).toBe(0);
    },
  );

  test("reports a file whose bytes storage does not have and answers with an error", async () => {
    const { get, reported } = await setup();

    const response = await get(`${SITE}/`);

    expect(response.status).toBe(500);
    expect(await response.text()).toBe("");
    expect(reported).toEqual([new Error("content not held")]);
    expect(Object.fromEntries(response.headers)).toMatchObject(
      PROTOTYPE_HEADERS,
    );
  });
});
