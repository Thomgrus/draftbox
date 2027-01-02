import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import { prototypeSite } from "../../../src/adapters/http/site.ts";
import { systemClock } from "../../../src/adapters/system/clock.ts";
import {
  randomPassTickets,
  randomPassVerifiers,
  randomPrototypeSessionTokens,
  randomSessionTokens,
} from "../../../src/adapters/system/session-tokens.ts";
import {
  beginPass,
  issuePass,
  redeemPass,
} from "../../../src/application/pass.ts";
import { servePrototypeFile } from "../../../src/application/serve-prototype-file.ts";
import { foundSpaceAccess } from "../../../src/domain/access.ts";
import { parsePassChallenge } from "../../../src/domain/pass.ts";
import { parseSessionToken } from "../../../src/domain/session.ts";
import { parseManifest, versionAfter } from "../../../src/domain/version.ts";
import { inMemoryStore } from "../../application/in-memory-store.ts";
import {
  hero,
  landing,
  owner,
  pricing,
  publishIn,
} from "../../contracts/store.ts";
import { signIn } from "../../signed-in.ts";
import { unwrap } from "../../unwrap.ts";
import { PROTOTYPE_HEADERS } from "./expected-headers.ts";

const DOMAIN = "draftbox.example";
const APP = "https://app.example:8443";
// A prototype is reached the way the application is, whatever the request
// tells of its own scheme and port.
const BACK = `https://${hero.id}.${DOMAIN}:8443`;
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

// What is at the address of the prototype. One that is private again was
// public for a while, and one that is switched off is public where the
// installation lets none be.
type Contents =
  "published" | "empty" | "missing" | "private-again" | "switched-off";

type Overrides = Partial<Parameters<typeof prototypeSite>[0]>;

async function setup(overrides: Overrides = {}, there: Contents = "published") {
  const store = inMemoryStore({
    spaces: [{ space: landing, access: foundSpaceAccess(owner) }],
    prototypes: there === "missing" ? [pricing] : [hero, pricing],
  });
  if (there !== "empty" && there !== "missing")
    await publishIn(store, hero.id, (latest) =>
      versionAfter(latest, {
        prototypeId: hero.id,
        files: unwrap(parseManifest([home, style, summer])),
        createdAt: new Date("2026-03-01T00:00:00Z"),
        client: undefined,
      }),
    );
  const reported: unknown[] = [];
  const session = signIn(store, systemClock);
  const passes = {
    ...store,
    clock: systemClock,
    tokens: randomSessionTokens,
    prototypeTokens: randomPrototypeSessionTokens,
    tickets: randomPassTickets,
    verifiers: randomPassVerifiers,
  };
  const issue = issuePass(passes);
  const site = prototypeSite({
    servePrototypeFile: servePrototypeFile({
      ...store,
      publicLinks: there !== "switched-off",
    }),
    resolvePrototypeSession: session.resolvePrototypeSession,
    beginPass: beginPass(passes),
    redeemPass: redeemPass(passes),
    origin: APP,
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
  // Stands for the application: signs someone in and gives the ticket of
  // the pass that the address a browser was sent to asks for.
  async function passFor(email: string, location: string) {
    const asked = new URL(location).searchParams;
    const cookie = await session.cookie(email);
    const ticket = await issue.execute({
      token: unwrap(parseSessionToken(cookie.split("=")[1] ?? "")),
      prototypeId: hero.id,
      challenge: unwrap(parsePassChallenge(asked.get("challenge") ?? "")),
    });
    return ticket ?? "";
  }
  // Goes to an address as someone who holds no session there, and gives
  // what the browser is told.
  async function visit(url: string, headers: Record<string, string> = {}) {
    return told(
      await get(url, { as: null, headers: { ...VISIT, ...headers } }),
    );
  }
  // Brings back what a browser kept and the ticket it was given.
  async function back(cookie: string | undefined, query: string) {
    const headers = { ...RETURN, ...(cookie === undefined ? {} : { cookie }) };
    return told(
      await get(`${SITE}${PASS_RETURN}${query}`, { as: null, headers }),
    );
  }
  // Stands for the owner, who makes the prototype public or private.
  const open = (kind: "anyone" | "invited") =>
    store.prototypes.open(
      hero.id,
      owner,
      kind === "anyone" ? { kind, since: new Date() } : { kind },
    );
  return { get, upload, reported, session, passFor, visit, back, open, store };
}

// What a browser says when someone goes to an address.
const VISIT = {
  "sec-fetch-mode": "navigate",
  "sec-fetch-dest": "document",
  "sec-fetch-site": "none",
};

// What a browser says when the application sends it back.
const RETURN = { ...VISIT, "sec-fetch-site": "cross-site" };

const PASS_RETURN = "/.draftbox/pass";

// Where the application tells someone that a prototype opens nothing for
// them, and that they did not get through signing in to it.
const nothingAt = (id: string) => `${APP}/visits/${id}`;
const UNFINISHED = `${APP}/sign-in/unfinished?prototype=${hero.id}`;

// What a browser leaves with, always the same where answers are compared.
const VERIFIER = randomPassVerifiers.draw();
const LEFT = {
  verifier: VERIFIER,
  challenge: randomPassVerifiers.challengeOf(VERIFIER),
};

// What tells a browser to forget its prototype session, and that its pass
// was just taken, in any order.
const FORGET_SESSION = [
  "Max-Age=0",
  "Path=/",
  "Secure",
  "__Host-prototype-session=",
];
const FORGET_TAKEN = ["Max-Age=0", "Path=/", "Secure", "__Host-pass-taken="];

// What every cookie that is kept carries, in any order.
const KEPT = ["HttpOnly", "Path=/", "SameSite=Lax", "Secure"];

// What tells a browser to forget what it left with for the challenge an
// address carries, in any order.
function forget(location: string | null) {
  const challenge = new URL(location ?? "").searchParams.get("challenge");
  return ["Max-Age=0", "Path=/", "Secure", `__Host-pass-${challenge}=`];
}

// What a browser keeps when it leaves with a verifier for an address.
function leaving(verifier: string, wanted: string) {
  const challenge = createHash("sha256").update(verifier).digest("hex");
  const address = Buffer.from(wanted).toString("base64url");
  return `__Host-pass-${challenge}=${verifier}.${address}`;
}

const { "cache-control": _, ...PASSING_HEADERS } = PROTOTYPE_HEADERS;

function told(response: Response) {
  const cookies = response.headers
    .getSetCookie()
    .map((cookie) => cookie.split("; ").sort());
  // The name and value of the cookie of a name that the answer sets.
  const kept = (name: string) =>
    cookies.flat().find((part) => part.startsWith(name));
  return {
    status: response.status,
    location: response.headers.get("location"),
    cache: response.headers.get("cache-control"),
    headers: Object.fromEntries(response.headers),
    cookies,
    kept,
    // The name and value of what the browser keeps when it leaves.
    left: () => kept("__Host-pass-") ?? "",
  };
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

describe("coming to a prototype without a session", () => {
  test("sends who visits to the application for a pass, with a verifier and the address to keep for eleven minutes", async () => {
    const { visit } = await setup();

    const sent = await visit(`${SITE}/styles/caf%C3%A9.css?v=1.2&a=b`);

    const [name = "", value = ""] = sent.left().split("=");
    const [verifier = "", address = ""] = value.split(".");
    const challenge = createHash("sha256").update(verifier).digest("hex");
    expect(sent).toMatchObject({
      status: 303,
      location: `${APP}/pass?prototype=${hero.id}&challenge=${challenge}`,
      cache: "no-store",
    });
    expect(sent.headers).toMatchObject(PASSING_HEADERS);
    expect(name).toBe(`__Host-pass-${challenge}`);
    expect(Buffer.from(verifier, "base64url")).toHaveLength(32);
    expect(Buffer.from(address, "base64url").toString()).toBe(
      "/styles/caf%C3%A9.css?v=1.2&a=b",
    );
    expect(sent.cookies).toHaveLength(1);
    expect(sent.cookies[0]).toHaveLength(KEPT.length + 2);
    expect(sent.cookies[0]).toEqual(
      expect.arrayContaining([...KEPT, "Max-Age=660"]),
    );
  });

  test("sends who visits with a session that does not stand", async () => {
    const { visit, session } = await setup();

    const sent = await visit(`${SITE}/`, {
      cookie: await session.cookieAt(pricing.id, owner),
    });

    expect(sent.status).toBe(303);
  });

  test.each([
    ["a page that loads a part of itself", { "sec-fetch-dest": "image" }],
    ["a frame", { "sec-fetch-dest": "iframe" }],
    ["a script that asks", { "sec-fetch-mode": "cors" }],
  ])("refuses %s, and sends it nowhere", async (_, headers) => {
    const { visit } = await setup();

    const refused = await visit(`${SITE}/`, headers);

    expect(refused).toMatchObject({ status: 401, location: null, cookies: [] });
    expect(refused.headers).toMatchObject(PROTOTYPE_HEADERS);
  });

  test("refuses a visit that only asks for the headers", async () => {
    const { get } = await setup();

    const refused = await get(`${SITE}/`, {
      as: null,
      method: "HEAD",
      headers: VISIT,
    });

    expect(refused.status).toBe(401);
  });

  test("brings back to an address of 256 characters, and to the entry page from a longer one", async () => {
    const { visit } = await setup();
    const longest = `/${"a".repeat(251)}?b=c`;
    const address = (wanted: string) =>
      Buffer.from(wanted).toString("base64url");

    const kept = await visit(`${SITE}${longest}`);
    const dropped = await visit(`${SITE}${longest}d`);

    expect(kept.left().split(".")[1]).toBe(address(longest));
    expect(dropped.left().split(".")[1]).toBe(address("/"));
  });

  test("has a browser that keeps eight leaves give them up, and one that keeps seven keep them", async () => {
    const { visit } = await setup();
    const leaves = Array.from({ length: 8 }, (_, index) =>
      leaving(`${index}`.repeat(43), "/"),
    );
    const names = leaves.map((leave) => leave.split("=", 1).join(""));
    // What a prototype's own script may have planted is left alone.
    const others = [
      "__Host-pass-x=1",
      `xxxxxxxxxxxx${"0".repeat(64)}=1`,
      "__Host-prototype-session=x",
    ].join("; ");

    const seven = await visit(`${SITE}/`, {
      cookie: `${others}; ${leaves.slice(1).join("; ")}`,
    });
    const eight = await visit(`${SITE}/`, {
      cookie: `${others}; ${leaves.join("; ")}`,
    });

    expect(seven.cookies).toHaveLength(1);
    expect(eight.cookies.slice(0, 8)).toEqual(
      names.map((name) => ["Max-Age=0", "Path=/", "Secure", `${name}=`]),
    );
    expect(eight.cookies).toHaveLength(9);
    expect(eight.cookies[8]).toEqual(
      expect.arrayContaining([...KEPT, "Max-Age=660"]),
    );
  });

  test("has a browser that keeps more than eight leaves give them all up", async () => {
    const { visit } = await setup();
    const leaves = Array.from({ length: 9 }, (_, index) =>
      leaving(`${index}`.repeat(43), "/"),
    );

    const sent = await visit(`${SITE}/`, { cookie: leaves.join("; ") });

    const forgotten = sent.cookies.filter((cookie) =>
      cookie.includes("Max-Age=0"),
    );
    expect(sent.cookies).toHaveLength(10);
    expect(forgotten.map((cookie) => cookie[3])).toEqual(
      expect.arrayContaining(
        leaves.map((leave) => `${leave.split("=", 1).join("")}=`),
      ),
    );
    expect(forgotten).toHaveLength(9);
  });

  test("gives who brings the pass back a session for a week, sends them where they were going and serves them", async () => {
    const { get, upload, visit, back, passFor } = await setup();
    upload();
    const sent = await visit(`${SITE}/index.html?a=1.2`);
    const ticket = await passFor(owner, sent.location ?? "");

    const returned = await back(sent.left(), `?ticket=${ticket}`);
    const served = await get(`${SITE}/index.html?a=1.2`, {
      as: null,
      headers: { cookie: returned.kept("__Host-prototype-session=") ?? "" },
    });

    expect(returned).toMatchObject({
      status: 303,
      location: `${BACK}/index.html?a=1.2`,
      cache: "no-store",
    });
    expect(returned.headers).toMatchObject(PASSING_HEADERS);
    const [forgotten, session, taken] = returned.cookies;
    expect(returned.cookies).toHaveLength(3);
    expect(forgotten).toEqual(forget(sent.location));
    expect(session).toHaveLength(KEPT.length + 2);
    expect(session).toEqual(
      expect.arrayContaining([
        ...KEPT,
        "Max-Age=604800",
        expect.stringMatching(/^__Host-prototype-session=.+$/),
      ]),
    );
    expect(taken).toEqual(
      [...KEPT, "Max-Age=60", "__Host-pass-taken=1"].sort(),
    );
    expect(served.status).toBe(200);
    expect(await served.text()).toBe(HOME);
  });

  test("brings each of two pages opened at once back to its own address", async () => {
    const { visit, back, passFor } = await setup();
    const first = await visit(`${SITE}/index.html`);
    const second = await visit(`${SITE}/styles/`);
    const both = `${first.left()}; ${second.left()}`;

    const firstBack = await back(
      both,
      `?ticket=${await passFor(owner, first.location ?? "")}`,
    );
    const secondBack = await back(
      both,
      `?ticket=${await passFor(owner, second.location ?? "")}`,
    );

    expect(firstBack.location).toBe(`${BACK}/index.html`);
    expect(firstBack.cookies[0]).toEqual(forget(first.location));
    expect(secondBack.location).toBe(`${BACK}/styles/`);
    expect(secondBack.cookies[0]).toEqual(forget(second.location));
  });

  test("takes a pass once", async () => {
    const { visit, back, passFor } = await setup();
    const sent = await visit(`${SITE}/`);
    const ticket = await passFor(owner, sent.location ?? "");
    await back(sent.left(), `?ticket=${ticket}`);

    const again = await back(sent.left(), `?ticket=${ticket}`);

    expect(again.location).toBe(UNFINISHED);
  });

  test.each<[string, (ticket: string) => string, boolean]>([
    ["no ticket", () => "", true],
    ["a ticket that is none", () => "?ticket=x", true],
    ["a ticket that no pass has", () => `?ticket=${"a".repeat(43)}`, true],
    [
      "its ticket twice",
      (ticket) => `?ticket=${ticket}&ticket=${ticket}`,
      true,
    ],
    [
      "its ticket after an empty one",
      (ticket) => `?ticket=&ticket=${ticket}`,
      true,
    ],
    ["nothing kept from the visit", (ticket) => `?ticket=${ticket}`, false],
  ])("has who comes back with %s try again", async (_, query, keeps) => {
    const { visit, back, passFor } = await setup();
    const sent = await visit(`${SITE}/`);
    const ticket = await passFor(owner, sent.location ?? "");

    const refused = await back(keeps ? sent.left() : undefined, query(ticket));

    expect(refused).toMatchObject({
      status: 303,
      location: UNFINISHED,
      cache: "no-store",
      cookies: [],
    });
    expect(refused.headers).toMatchObject(PASSING_HEADERS);
  });

  test("refuses a script that asks where passes are brought back, and sends it nowhere", async () => {
    const { get } = await setup();

    const refused = told(
      await get(`${SITE}${PASS_RETURN}?ticket=x`, { as: null }),
    );

    expect(refused).toMatchObject({ status: 400, location: null, cookies: [] });
    expect(refused.headers).toMatchObject(PROTOTYPE_HEADERS);
  });

  test("takes no pass that was brought back once without what the browser kept", async () => {
    const { visit, back, passFor } = await setup();
    const sent = await visit(`${SITE}/`);
    const ticket = await passFor(owner, sent.location ?? "");
    await back(undefined, `?ticket=${ticket}`);

    const again = await back(sent.left(), `?ticket=${ticket}`);

    expect(again.location).toBe(UNFINISHED);
  });

  test("refuses the pass of a visit to the browser of another", async () => {
    const { visit, back, passFor } = await setup();
    const sent = await visit(`${SITE}/`);
    const other = await visit(`${SITE}/`);
    const ticket = await passFor(owner, sent.location ?? "");

    const refused = await back(other.left(), `?ticket=${ticket}`);

    expect(refused).toMatchObject({ location: UNFINISHED, cookies: [] });
  });

  test("refuses a browser that kept another verifier under the name of the visit", async () => {
    const { visit, back, passFor } = await setup();
    const sent = await visit(`${SITE}/`);
    const other = await visit(`${SITE}/`);
    const ticket = await passFor(owner, sent.location ?? "");
    const [name] = sent.left().split("=");
    const [, value] = other.left().split("=");

    const refused = await back(`${name}=${value}`, `?ticket=${ticket}`);

    expect(refused.location).toBe(UNFINISHED);
  });

  test("tells who may not view the prototype at the application, and has the browser forget who it was there", async () => {
    const { visit, back, passFor } = await setup();
    const sent = await visit(`${SITE}/`);
    const ticket = await passFor(stranger, sent.location ?? "");

    const refused = await back(sent.left(), `?ticket=${ticket}`);

    expect(refused).toMatchObject({
      status: 303,
      location: nothingAt(hero.id),
      cache: "no-store",
      cookies: [FORGET_SESSION],
    });
  });

  test.each([
    ["an address that is no path", "evil.example"],
    ["an address that only holds a path", "evil.example/"],
    ["an address with a line break", "/a\r\nb"],
    ["an address with a space", "/a b"],
    ["no address", ""],
  ])("refuses who comes back having kept %s", async (_, wanted) => {
    const { visit, back, passFor } = await setup();
    const sent = await visit(`${SITE}/`);
    const ticket = await passFor(owner, sent.location ?? "");
    const [verifier = ""] = sent.left().split("=")[1]?.split(".") ?? [];

    const refused = await back(leaving(verifier, wanted), `?ticket=${ticket}`);

    expect(refused.location).toBe(UNFINISHED);
  });

  test.each([
    ["no dot", (kept: string) => kept.replace(".", "")],
    ["a verifier that is none", (kept: string) => kept.replace("=", "=x")],
    ["what it kept twice", (kept: string) => `${kept}; ${kept}`],
  ])("refuses who comes back having kept %s", async (_, spoil) => {
    const { visit, back, passFor } = await setup();
    const sent = await visit(`${SITE}/`);
    const ticket = await passFor(owner, sent.location ?? "");

    const refused = await back(spoil(sent.left()), `?ticket=${ticket}`);

    expect(refused.location).toBe(UNFINISHED);
  });

  test("stays at the prototype's address, whatever address the browser kept", async () => {
    const { visit, back, passFor } = await setup();
    const sent = await visit(`${SITE}/`);
    const ticket = await passFor(owner, sent.location ?? "");
    const [verifier = ""] = sent.left().split("=")[1]?.split(".") ?? [];

    const returned = await back(
      leaving(verifier, "//evil.example/"),
      `?ticket=${ticket}`,
    );

    expect(returned.location).toBe(`${BACK}//evil.example/`);
    expect(new URL(returned.location ?? "").origin).toBe(BACK);
  });

  test("takes no pass from a request that only asks for the headers", async () => {
    const { get, visit, back, passFor } = await setup();
    const sent = await visit(`${SITE}/`);
    const ticket = await passFor(owner, sent.location ?? "");

    const head = await get(`${SITE}${PASS_RETURN}?ticket=${ticket}`, {
      as: null,
      method: "HEAD",
      headers: { ...RETURN, cookie: sent.left() },
    });
    const returned = await back(sent.left(), `?ticket=${ticket}`);

    expect(head.status).toBe(401);
    expect(returned.status).toBe(303);
  });

  test("sends who kept no session after their pass nowhere but to a page, and lets them try again", async () => {
    const { visit, back, passFor } = await setup();
    const sent = await visit(`${SITE}/`);
    const ticket = await passFor(owner, sent.location ?? "");
    const returned = await back(sent.left(), `?ticket=${ticket}`);
    const taken = returned.kept("__Host-pass-taken=") ?? "";

    const stopped = await visit(`${SITE}/`, { cookie: taken });
    const again = await visit(`${SITE}/`);

    expect(stopped).toMatchObject({
      status: 303,
      location: UNFINISHED,
      cookies: [FORGET_TAKEN],
    });
    expect(again.location).toMatch(/\/pass\?prototype=/);
  });

  test("gives who brings a pass back a session, even when that of another page was just taken", async () => {
    const { visit, back, passFor } = await setup();
    const sent = await visit(`${SITE}/`);
    const ticket = await passFor(owner, sent.location ?? "");

    const returned = await back(
      `${sent.left()}; __Host-pass-taken=1`,
      `?ticket=${ticket}`,
    );

    expect(returned.location).toBe(`${BACK}/`);
    expect(returned.cookies).toContainEqual(
      expect.arrayContaining([
        expect.stringMatching(/^__Host-prototype-session=.+$/),
      ]),
    );
  });

  test("has who arrives with their session forget that their pass was taken", async () => {
    const { get, upload, session } = await setup();
    upload();
    const cookie = await session.cookieAt(hero.id, owner);

    const arrived = told(
      await get(`${SITE}/`, {
        as: null,
        headers: { ...VISIT, cookie: `${cookie}; __Host-pass-taken=1` },
      }),
    );

    expect(arrived).toMatchObject({ status: 200, cookies: [FORGET_TAKEN] });
  });
});

describe("a public prototype", () => {
  const anyone = { as: null };

  async function opened(overrides: Overrides = {}) {
    const made = await setup(overrides);
    made.upload();
    await made.open("anyone");
    return made;
  }

  test("is served to who shows no session, with the headers of a private one and no cookie", async () => {
    const { get } = await opened();

    const page = await get(`${SITE}/`, { ...anyone, headers: VISIT });
    const part = await get(`${SITE}/styles/caf%C3%A9.css`, {
      ...anyone,
      headers: { "sec-fetch-site": "same-origin", "sec-fetch-dest": "style" },
    });

    expect(page.status).toBe(200);
    expect(await page.text()).toBe(HOME);
    expect(Object.fromEntries(page.headers)).toEqual({
      "content-type": "text/html; charset=utf-8",
      "content-length": String(HOME.length),
      etag: ETAG,
      ...PROTOTYPE_HEADERS,
    });
    expect(await part.text()).toBe(STYLE);
    expect(part.headers.getSetCookie()).toEqual([]);
  });

  test("answers who asks for the headers, or with the tag of what they have", async () => {
    const { get } = await opened();

    const head = await get(`${SITE}/`, { ...anyone, method: "HEAD" });
    const same = await get(`${SITE}/`, {
      ...anyone,
      headers: { "if-none-match": ETAG },
    });

    expect(head.status).toBe(200);
    expect(head.headers.get("etag")).toBe(ETAG);
    expect(same.status).toBe(304);
  });

  test.each<[string, (session: ReturnType<typeof signIn>) => Promise<string>]>([
    ["of someone who was not invited", (it) => it.cookieAt(hero.id, stranger)],
    ["of its owner", (it) => it.cookieAt(hero.id, owner)],
    ["of another prototype", (it) => it.cookieAt(pricing.id, stranger)],
    [
      "that nobody has",
      async () => `__Host-prototype-session=${"a".repeat(43)}`,
    ],
    ["that is none", async () => "__Host-prototype-session=x"],
  ])(
    "gives who shows a session %s the same answer, and the journal nothing",
    async (_, held) => {
      const { get, session, store } = await opened();
      const answer = async (headers: Record<string, string>) => {
        const response = await get(`${SITE}/`, {
          ...anyone,
          headers: { ...VISIT, ...headers },
        });
        return [
          response.status,
          Object.fromEntries(response.headers),
          await response.text(),
        ];
      };

      expect(await answer({ cookie: await held(session) })).toEqual(
        await answer({}),
      );
      expect(store.events).toEqual([]);
    },
  );

  test("opens to nobody else from the first request that follows its way back to private, even one that only asks whether the file changed", async () => {
    const { get, open, visit } = await opened();
    const again = {
      ...anyone,
      headers: { "sec-fetch-mode": "cors", "if-none-match": ETAG },
    };
    const before = await get(`${SITE}/`, again);

    await open("invited");

    expect(before.status).toBe(304);
    expect((await get(`${SITE}/`, again)).status).toBe(401);
    expect((await visit(`${SITE}/`)).location).toMatch(/\/pass\?prototype=/);
  });

  test.each([
    ["a worker", { "service-worker": "script" }],
    ["a page elsewhere", { "sec-fetch-site": "cross-site" }],
  ])("is not handed to %s, as a private one is not", async (_, headers) => {
    const { get } = await opened();

    const response = await get(`${SITE}/`, { ...anyone, headers });

    expect(response.status).toBe(403);
  });

  test("sends who goes to a page it has not to the one that tells so, and a script nowhere", async () => {
    const { get, visit } = await opened();

    const visited = await visit(`${SITE}/missing.html`);
    const asked = await get(`${SITE}/missing.html`, anyone);

    expect(visited).toMatchObject({
      status: 303,
      location: nothingAt(hero.id),
      cookies: [],
    });
    expect(asked.status).toBe(404);
  });
});

describe("going to a prototype that opens nothing", () => {
  const whole = async (response: Response) => ({
    status: response.status,
    headers: [...response.headers],
    body: await response.text(),
  });

  // What someone finds who may not view the prototype, whatever is there.
  // The browser keeps the session of who could view it once: a deleted
  // prototype has none, so that the browser then shows one of nothing.
  async function asStranger(there: Contents) {
    const made = await setup({ beginPass: { execute: () => LEFT } }, there);
    if (there === "private-again" || there === "switched-off") {
      await made.open("anyone");
    }
    if (there === "private-again") await made.open("invited");
    const cookie =
      there === "missing"
        ? `__Host-prototype-session=${"a".repeat(43)}`
        : await made.session.cookieAt(hero.id, stranger);
    return {
      ...made,
      cookie,
      go: async (path: string, { method = "GET", headers = {} }: Call = {}) =>
        whole(
          await made.get(`${SITE}${path}`, {
            as: null,
            method,
            headers: { ...VISIT, cookie, ...headers },
          }),
        ),
    };
  }

  // Each way to ask, with what it adds to the cookies of the browser.
  const WAYS: readonly [string, Call, string][] = [
    ["visits", {}, ""],
    ["visits again, its pass just taken,", {}, "__Host-pass-taken=1"],
    ["asks for the headers of", { method: "HEAD" }, ""],
    ["asks by a script for", { headers: { "sec-fetch-mode": "cors" } }, ""],
    ["frames", { headers: { "sec-fetch-dest": "iframe" } }, ""],
    [
      "asks with the tag of the file for",
      { headers: { "sec-fetch-mode": "cors", "if-none-match": ETAG } },
      "",
    ],
  ];
  const PATHS = [
    ["the entry page", "/"],
    ["a file it has", "/styles/caf%C3%A9.css"],
    ["a file it has not", "/missing.html"],
    ["a folder it has", "/%C3%A9t%C3%A9%202026"],
    ["a path that is not valid encoding", "/%E0%A4%A"],
  ] as const;

  test.each(
    WAYS.flatMap(([way, call, taken]) =>
      PATHS.map(([name, path]) => ({ way, name, path, call, taken })),
    ),
  )(
    "tells a stranger whose browser $way $name what it tells one with no session, whether or not it exists or has a version",
    async ({ path, call, taken }) => {
      const answer = async (there: Contents, known: boolean) => {
        const { go, cookie } = await asStranger(there);
        const held = `${known ? cookie : ""}; ${taken}`;
        // From the site itself, which a browser lets ask in any way.
        const headers = {
          "sec-fetch-site": "same-origin",
          ...call.headers,
          cookie: held,
        };
        return go(path, { ...call, headers });
      };

      const nobody = await answer("published", false);

      expect(await answer("published", true)).toEqual(nobody);
      expect(await answer("empty", true)).toEqual(nobody);
      expect(await answer("missing", true)).toEqual(nobody);
      expect(await answer("private-again", true)).toEqual(nobody);
      expect(await answer("switched-off", true)).toEqual(nobody);
      expect(await answer("missing", false)).toEqual(nobody);
      expect(await answer("private-again", false)).toEqual(nobody);
      expect(await answer("switched-off", false)).toEqual(nobody);
    },
  );

  test("tells a stranger who comes back with a pass nothing of whether it exists or has a version", async () => {
    const returned = async (there: Contents) => {
      const { go, passFor } = await asStranger(there);
      const sent = new Map((await go("/")).headers);
      const ticket = await passFor(stranger, sent.get("location") ?? "");
      return go(`${PASS_RETURN}?ticket=${ticket}`, {
        headers: { cookie: sent.get("set-cookie") ?? "" },
      });
    };

    const there = await returned("published");

    expect(new Map(there.headers).get("location")).toBe(nothingAt(hero.id));
    expect(await returned("empty")).toEqual(there);
    expect(await returned("missing")).toEqual(there);
  });

  test("asks the application again who visits, when who they were there may not view it", async () => {
    const { get, visit, back, upload, session, passFor } = await setup();
    upload();
    const cookie = await session.cookieAt(hero.id, stranger);

    const sent = await visit(`${SITE}/`, { cookie });
    const ticket = await passFor(owner, sent.location ?? "");
    const returned = await back(
      `${cookie}; ${sent.left()}`,
      `?ticket=${ticket}`,
    );
    const served = await get(`${SITE}/`, {
      as: null,
      headers: {
        ...VISIT,
        cookie: returned.kept("__Host-prototype-session=") ?? "",
      },
    });

    expect(sent.location).toMatch(/\/pass\?prototype=/);
    expect(served.status).toBe(200);
  });

  test("sends who may not view it, and whose pass was just taken, to no other pass", async () => {
    const { visit, session } = await setup();
    const cookie = await session.cookieAt(hero.id, stranger);

    const refused = await visit(`${SITE}/`, {
      cookie: `${cookie}; __Host-pass-taken=1`,
    });

    expect(refused).toMatchObject({
      status: 303,
      location: UNFINISHED,
      cookies: [FORGET_TAKEN],
    });
  });

  test("sends who may view it to the same page from an address with no file, and leaves them their session", async () => {
    const { get } = await setup();

    const refused = told(await get(`${SITE}/missing.html`, { headers: VISIT }));

    expect(refused).toMatchObject({
      status: 303,
      location: nothingAt(hero.id),
      cookies: [],
    });
  });

  test("sends who goes to what can be no prototype to the page of an address with nothing", async () => {
    const { visit } = await setup();

    const refused = await visit(`https://www.${DOMAIN}/`);

    expect(refused).toMatchObject({
      status: 303,
      location: `${APP}/visits`,
      cookies: [],
    });
  });

  test("has who visits while something breaks try again, and reports it", async () => {
    const { get, reported } = await setup();

    const failed = told(await get(`${SITE}/`, { headers: VISIT }));

    expect(failed).toMatchObject({
      status: 303,
      location: `${APP}/failed?prototype=${hero.id}`,
      cache: "no-store",
    });
    expect(reported).toEqual([new Error("content not held")]);
  });

  test.each([
    ["a script that asks", { "sec-fetch-mode": "cors" }],
    ["a frame", { "sec-fetch-dest": "iframe" }],
  ])(
    "tells %s for who may view it that a file is not found, and nothing more",
    async (_, other) => {
      const { get } = await setup();
      const headers = { ...VISIT, ...other, "sec-fetch-site": "same-origin" };

      const refused = told(await get(`${SITE}/missing.html`, { headers }));

      expect(refused).toMatchObject({
        status: 404,
        location: null,
        cookies: [],
      });
    },
  );
});
