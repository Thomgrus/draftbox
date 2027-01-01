import { describe, expect, test } from "vitest";
import { signInPages } from "../../../src/adapters/http/sign-in.ts";
import {
  randomPassTickets,
  randomSessionTokens,
} from "../../../src/adapters/system/session-tokens.ts";
import { issuePass } from "../../../src/application/pass.ts";
import { resolveSession } from "../../../src/application/resolve-session.ts";
import {
  beginSignIn,
  completeSignIn,
} from "../../../src/application/sign-in.ts";
import { parsePassTicket } from "../../../src/domain/pass.ts";
import { parseSessionToken } from "../../../src/domain/session.ts";
import { inMemoryIdentityProvider } from "../../application/in-memory-identity-provider.ts";
import { inMemoryStore } from "../../application/in-memory-store.ts";
import { signIn } from "../../signed-in.ts";
import { present, unwrap } from "../../unwrap.ts";
import { APPLICATION_HEADERS } from "./expected-headers.ts";

const ORIGIN = "https://draftbox.example";
const guest = "guest@example.com";
const owner = "owner@example.com";

// What tells a browser to forget the transaction of its sign-in, in any
// order: the cookie emptied and already expired, with the path and the
// encryption its name demands.
const FORGET = ["Max-Age=0", "Path=/", "Secure", "__Host-sign-in="];

// The same for the pass that was wanted before the sign-in.
const FORGET_WANTED = ["Max-Age=0", "Path=/", "Secure", "__Host-pass-wanted="];

// The same for the page that was wanted before the sign-in.
const FORGET_PAGE = ["Max-Age=0", "Path=/", "Secure", "__Host-page-wanted="];

// What every return from the identity provider has the browser forget.
const FORGOTTEN = [FORGET, FORGET_WANTED, FORGET_PAGE];

// What a browser keeps of the page it wanted, as the cookie holds it.
const pageWanted = (page: string) =>
  `__Host-page-wanted=${Buffer.from(page).toString("base64url")}`;

// The same when they asked to choose the account they sign in with.
const chosenPageWanted = (page: string) =>
  pageWanted(page).replace("=", "=chosen.");

const PROTOTYPES = "prototypes.example";
const HERO = "p1aaaaaaaaaa";
const CHALLENGE = "c".repeat(64);
const ASKED = `/pass?prototype=${HERO}&challenge=${CHALLENGE}`;
const WANTED = `__Host-pass-wanted=${HERO}.${CHALLENGE}`;

// What every cookie that is kept carries, in any order: out of the reach of
// scripts, over encryption only, for the whole host, and sent along when
// another site brings the browser here.
const KEPT = ["HttpOnly", "Path=/", "SameSite=Lax", "Secure"];

type Overrides = Partial<Parameters<typeof signInPages>[0]>;

function setup(overrides: Overrides = {}) {
  const store = inMemoryStore();
  const identity = inMemoryIdentityProvider();
  const clock = { now: () => new Date("2026-03-01T08:00:00Z") };
  const deps = {
    ...store,
    identity: identity.provider,
    tokens: randomSessionTokens,
    tickets: randomPassTickets,
    clock,
  };
  const reported: unknown[] = [];
  const pages = signInPages({
    beginSignIn: beginSignIn(deps),
    completeSignIn: completeSignIn(deps),
    issuePass: issuePass(deps),
    origin: ORIGIN,
    prototypesDomain: PROTOTYPES,
    report: (error) => reported.push(error),
    ...overrides,
  });
  const resolve = resolveSession(deps);
  async function get(
    path: string,
    cookie?: string,
    method = "GET",
    headers: Record<string, string> = {},
  ) {
    const response = await pages(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: { ...headers, ...(cookie !== undefined && { cookie }) },
      }),
    );
    return {
      status: response.status,
      location: response.headers.get("location"),
      // Each cookie the answer sets, as its sorted parts.
      cookies: response.headers
        .getSetCookie()
        .map((cookie) => cookie.split("; ").sort()),
      cache: response.headers.get("cache-control"),
      headers: Object.fromEntries(response.headers),
      body: await response.text(),
    };
  }
  // The same, for someone whose browser says that they go there.
  const visit = (path: string, cookie?: string) =>
    get(path, cookie, "GET", {
      "sec-fetch-mode": "navigate",
      "sec-fetch-dest": "document",
    });
  // Begins a sign-in, and gives what the browser then keeps and where it
  // was sent.
  async function begun() {
    const { location, cookies } = await get("/sign-in");
    const [kept = []] = cookies;
    const pair = kept.find((part) => part.startsWith("__Host-sign-in="));
    return { url: location ?? "", cookie: pair ?? "" };
  }
  // Who the session of a cookie that was set stands for.
  async function who(cookie: readonly string[] | undefined) {
    const pair = cookie?.find((part) => part.startsWith("__Host-session="));
    const token = tokenOf(pair);
    return token === undefined ? undefined : resolve.execute({ token });
  }
  // The pass whose ticket the address a browser was sent to carries, taken
  // from storage.
  async function passAt(location: string | null) {
    const ticket = new URL(location ?? "").searchParams.get("ticket") ?? "";
    return store.passes.take(
      randomPassTickets.idOf(unwrap(parsePassTicket(ticket))),
    );
  }
  return {
    get,
    visit,
    begun,
    who,
    passAt,
    reported,
    events: store.events,
    prove: identity.prove,
    decline: identity.decline,
    session: signIn(store, clock),
  };
}

// The token a session cookie holds, as the application reads tokens.
function tokenOf(pair: string | undefined) {
  const parsed = parseSessionToken(pair?.split("=")[1] ?? "");
  return parsed.ok ? parsed.value : undefined;
}

describe("signing in", () => {
  test("sends the browser to the identity provider, with a transaction to keep for ten minutes", async () => {
    const { get } = setup();

    const sent = await get("/sign-in");

    expect(sent).toMatchObject({
      status: 303,
      location: expect.stringMatching(/^memory:sign-in\?/),
      cache: "no-store",
      body: "",
    });
    expect(sent.headers).toMatchObject(APPLICATION_HEADERS);
    const [transaction, ...forgotten] = sent.cookies;
    expect(transaction).toHaveLength(KEPT.length + 2);
    expect(transaction).toEqual(
      expect.arrayContaining([
        ...KEPT,
        "Max-Age=600",
        expect.stringMatching(/^__Host-sign-in=.+$/),
      ]),
    );
    // Nowhere to go once signed in, whatever a sign-in that was given up
    // kept.
    expect(forgotten).toEqual([FORGET_WANTED, FORGET_PAGE]);
  });

  test("keeps the page it is asked to come back to, for ten minutes", async () => {
    const { get } = setup();

    const sent = await get("/sign-in?return=%2Fspaces%2Fabc%3Ftab%3D1");

    expect(sent.status).toBe(303);
    expect(sent.cookies.slice(1)).toEqual([
      FORGET_WANTED,
      [...KEPT, "Max-Age=600", pageWanted("/spaces/abc?tab=1")].sort(),
    ]);
  });

  test.each([
    ["another address", "https%3A%2F%2Fother.example%2F"],
    ["no path", "spaces"],
    ["a path with a line break", "%2Fspaces%0Aabc"],
    ["a path longer than a cookie holds", `%2F${"a".repeat(1024)}`],
    ["two pages", "%2Fspaces%2Fabc&return=%2Fspaces%2Fdef"],
  ])("keeps no page when asked to come back to %s", async (_, asked) => {
    const { get } = setup();

    const sent = await get(`/sign-in?return=${asked}`);

    expect(sent.status).toBe(303);
    expect(sent.cookies.slice(1)).toEqual([FORGET_WANTED, FORGET_PAGE]);
  });

  test("keeps the longest page a cookie holds", async () => {
    const { get } = setup();
    const page = `/${"a".repeat(1023)}`;

    const sent = await get(`/sign-in?return=${encodeURIComponent(page)}`);

    expect(sent.cookies.slice(1)).toEqual([
      FORGET_WANTED,
      [...KEPT, "Max-Age=600", pageWanted(page)].sort(),
    ]);
  });

  test.each([
    { page: "/spaces/abc?tab=1", to: `${ORIGIN}/spaces/abc?tab=1` },
    // Read as a path of this host, whatever it holds.
    { page: "//other.example/", to: `${ORIGIN}//other.example/` },
  ])(
    "comes back to the page that was wanted, $page, and has the browser forget it",
    async ({ page, to }) => {
      const { get, begun, prove, who } = setup();
      const { url, cookie } = await begun();
      const back = await prove(url, { email: guest });

      const returned = await get(
        `/sign-in/callback?${back}`,
        `${cookie}; ${pageWanted(page)}`,
      );

      expect(returned).toMatchObject({ status: 303, location: to });
      const [session, ...forgotten] = returned.cookies;
      expect(forgotten).toEqual(FORGOTTEN);
      expect(await who(session)).toBe(guest);
    },
  );

  test.each([
    { kept: "another address", wanted: pageWanted("https://other.example/") },
    { kept: "no path", wanted: pageWanted("spaces") },
    { kept: "a path with a line break", wanted: pageWanted("/spaces\nabc") },
    {
      kept: "a path longer than a cookie holds",
      wanted: pageWanted(`/${"a".repeat(1024)}`),
    },
    { kept: "nothing", wanted: pageWanted("") },
    {
      kept: "two pages",
      wanted: `${pageWanted("/spaces/abc")}; ${pageWanted("/spaces/def")}`,
    },
  ])(
    "comes back to the home page when the browser kept $kept as the page it wanted",
    async ({ wanted }) => {
      const { get, begun, prove } = setup();
      const { url, cookie } = await begun();
      const back = await prove(url, { email: guest });

      const returned = await get(
        `/sign-in/callback?${back}`,
        `${cookie}; ${wanted}`,
      );

      expect(returned).toMatchObject({ status: 303, location: "/" });
    },
  );

  test("gives a session for a week to the browser that comes back with a proof, and has it forget the transaction", async () => {
    const { get, begun, prove, who } = setup();
    const { url, cookie } = await begun();
    const back = await prove(url, { email: guest });

    const returned = await get(`/sign-in/callback?${back}`, cookie);

    expect(returned).toMatchObject({
      status: 303,
      location: "/",
      cache: "no-store",
      headers: expect.objectContaining(APPLICATION_HEADERS),
      body: "",
    });
    const [session, ...forgotten] = returned.cookies;
    expect(session).toHaveLength(KEPT.length + 2);
    expect(session).toEqual(
      expect.arrayContaining([
        ...KEPT,
        "Max-Age=604800",
        expect.stringMatching(/^__Host-session=.+$/),
      ]),
    );
    expect(forgotten).toEqual(FORGOTTEN);
    expect(await who(session)).toBe(guest);
  });

  test("closes the session the browser had", async () => {
    const { get, begun, prove, session } = setup();
    const before = await session.cookie(owner);
    const { url, cookie } = await begun();
    const back = await prove(url, { email: guest });

    await get(`/sign-in/callback?${back}`, `${before}; ${cookie}`);

    const token = tokenOf(before);
    expect(token).toBeDefined();
    expect(
      token && (await session.resolveSession.execute({ token })),
    ).toBeUndefined();
  });

  test("refuses someone who declined, and has the browser forget the transaction", async () => {
    const { get, begun, decline } = setup();
    const { url, cookie } = await begun();
    const back = await decline(url);

    const returned = await get(`/sign-in/callback?${back}`, cookie);

    expect(returned).toMatchObject({
      status: 403,
      location: null,
      cache: "no-store",
      headers: expect.objectContaining(APPLICATION_HEADERS),
      body: "",
    });
    expect(returned.cookies).toEqual(FORGOTTEN);
  });

  test.each([
    ["no transaction", () => undefined],
    ["its transaction twice", (cookie: string) => `${cookie}; ${cookie}`],
    ["what is no transaction", () => "__Host-sign-in=a b"],
    ["a transaction under another name", (cookie: string) => `x${cookie}`],
  ])("does not take back a browser that keeps %s", async (_, spoil) => {
    const { get, begun, prove, events } = setup();
    const { url, cookie } = await begun();
    const back = await prove(url, { email: guest });

    const returned = await get(`/sign-in/callback?${back}`, spoil(cookie));

    expect(returned).toMatchObject({ status: 403, location: null });
    expect(returned.cookies).toEqual(FORGOTTEN);
    expect(events).toEqual([{ kind: "sign-in-refused" }]);
  });

  test("reports a sign-in that fails, answers with an error and has the browser forget the transaction", async () => {
    const failure = new Error("the provider is down");
    const { get, begun, reported } = setup({
      completeSignIn: {
        async execute() {
          throw failure;
        },
      },
    });
    const { cookie } = await begun();

    const returned = await get("/sign-in/callback?code=x", cookie);

    expect(returned).toMatchObject({
      status: 500,
      body: "",
      cache: "no-store",
    });
    expect(returned.cookies).toEqual(FORGOTTEN);
    expect(reported).toEqual([failure]);
  });

  test("reports a sign-in that cannot begin and answers with an error", async () => {
    const failure = new Error("the provider is down");
    const { get, reported } = setup({
      beginSignIn: {
        async execute() {
          throw failure;
        },
      },
    });

    const sent = await get("/sign-in");

    expect(sent).toMatchObject({ status: 500, location: null, cookies: [] });
    expect(reported).toEqual([failure]);
  });

  test.each([
    ["GET", "/"],
    ["GET", "/sign-in/"],
    ["GET", "/sign-in/elsewhere"],
    ["POST", "/sign-in"],
    ["POST", "/sign-in/callback"],
  ])("answers not found to %s %s", async (method, path) => {
    const { get } = setup();

    const response = await get(path, undefined, method);

    expect(response).toMatchObject({
      status: 404,
      body: "",
      cache: "no-store",
    });
  });
});

describe("asking for a pass", () => {
  test("sends who is signed in back to the prototype's address with the ticket of a pass for their session", async () => {
    const { get, passAt, session } = setup({
      origin: "https://draftbox.example:8443",
    });
    const cookie = await session.cookie(guest);

    const sent = await get(ASKED, cookie);

    expect(sent).toMatchObject({
      status: 303,
      location: expect.stringMatching(
        new RegExp(
          `^https://${HERO}\\.prototypes\\.example:8443/\\.draftbox/pass\\?ticket=[\\w-]{43}$`,
        ),
      ),
      cache: "no-store",
      cookies: [],
      body: "",
    });
    expect(sent.headers).toMatchObject(APPLICATION_HEADERS);
    expect(await passAt(sent.location)).toMatchObject({
      sessionId: randomSessionTokens.idOf(present(tokenOf(cookie))),
      prototypeId: HERO,
      challenge: CHALLENGE,
    });
  });

  test.each([
    ["no session", () => undefined],
    ["a session that is over", () => `__Host-session=${"a".repeat(43)}`],
  ])(
    "sends who has %s to the identity provider, with the pass they want to keep for ten minutes",
    async (_, cookie) => {
      const { get } = setup();

      const sent = await get(ASKED, cookie());

      expect(sent).toMatchObject({
        status: 303,
        location: expect.stringMatching(/^memory:sign-in\?/),
        cache: "no-store",
      });
      const [transaction, ...wanted] = sent.cookies;
      expect(transaction).toEqual(
        expect.arrayContaining([
          ...KEPT,
          "Max-Age=600",
          expect.stringMatching(/^__Host-sign-in=.+$/),
        ]),
      );
      // The pass, and no page a sign-in that was given up kept.
      expect(wanted).toEqual([
        [...KEPT, "Max-Age=600", WANTED].sort(),
        FORGET_PAGE,
      ]);
    },
  );

  test.each([
    ["no prototype", `/pass?challenge=${CHALLENGE}`],
    ["a prototype that is none", `/pass?prototype=x&challenge=${CHALLENGE}`],
    ["no challenge", `/pass?prototype=${HERO}`],
    ["a challenge that is none", `/pass?prototype=${HERO}&challenge=x`],
    ["its prototype twice", `${ASKED}&prototype=${HERO}`],
    ["its challenge twice", `${ASKED}&challenge=${CHALLENGE}`],
  ])("refuses who asks with %s", async (_, asked) => {
    const { get, session } = setup();

    const refused = await get(asked, await session.cookie(guest));

    expect(refused).toMatchObject({ status: 400, location: null, cookies: [] });
  });

  test("gives who has just signed in the pass they wanted, and has the browser forget it", async () => {
    const { get, begun, prove, who, passAt } = setup();
    const { url, cookie } = await begun();
    const back = await prove(url, { email: guest });

    const returned = await get(
      `/sign-in/callback?${back}`,
      `${cookie}; ${WANTED}`,
    );

    const [session, ...forgotten] = returned.cookies;
    const token = tokenOf(
      session?.find((part) => part.startsWith("__Host-session=")),
    );
    expect(returned.status).toBe(303);
    expect(returned.location).toMatch(
      new RegExp(`^https://${HERO}\\.prototypes\\.example/\\.draftbox/pass\\?`),
    );
    expect(forgotten).toEqual(FORGOTTEN);
    expect(await who(session)).toBe(guest);
    expect(await passAt(returned.location)).toMatchObject({
      sessionId: randomSessionTokens.idOf(present(token)),
      prototypeId: HERO,
      challenge: CHALLENGE,
    });
  });

  test.each([
    ["a prototype that is none", `x.${CHALLENGE}`],
    ["a challenge that is none", `${HERO}.x`],
    ["a challenge and more", `${HERO}.${CHALLENGE}.x`],
    ["no dot", `${HERO}${CHALLENGE}`],
    ["a dot first", `.${HERO}.${CHALLENGE}`],
  ])(
    "sends who has just signed in to the application when they kept %s",
    async (_, wanted) => {
      const { get, begun, prove } = setup();
      const { url, cookie } = await begun();
      const back = await prove(url, { email: guest });

      const returned = await get(
        `/sign-in/callback?${back}`,
        `${cookie}; __Host-pass-wanted=${wanted}`,
      );

      expect(returned).toMatchObject({ status: 303, location: "/" });
    },
  );

  test("sends who has just signed in to the application when no pass is issued", async () => {
    const { get, begun, prove } = setup({
      issuePass: { execute: async () => undefined },
    });
    const { url, cookie } = await begun();
    const back = await prove(url, { email: guest });

    const returned = await get(
      `/sign-in/callback?${back}`,
      `${cookie}; ${WANTED}`,
    );

    expect(returned).toMatchObject({ status: 303, location: "/" });
  });
});

describe("being stopped while signing in", () => {
  const TRY_AGAIN = `${ORIGIN}/sign-in/unfinished`;
  const FAILED = `${ORIGIN}/failed`;
  const PAGE = pageWanted("/spaces/abc?tab=1");
  const CHOSEN = chosenPageWanted("/spaces/abc?tab=1");

  test.each([
    ["nothing", "", ""],
    ["a prototype", WANTED, `?prototype=${HERO}`],
    ["a page", PAGE, "?return=%2Fspaces%2Fabc%3Ftab%3D1"],
    [
      "a page, with an account to choose",
      CHOSEN,
      "?return=%2Fspaces%2Fabc%3Ftab%3D1&choose-account",
    ],
    ["a prototype, and a page", `${PAGE}; ${WANTED}`, `?prototype=${HERO}`],
  ])(
    "has who declined, and wanted %s, try again to get there",
    async (_, wanted, query) => {
      const { visit, begun, decline } = setup();
      const { url, cookie } = await begun();
      const back = await decline(url);

      const stopped = await visit(
        `/sign-in/callback?${back}`,
        `${cookie}; ${wanted}`,
      );

      expect(stopped).toMatchObject({
        status: 303,
        location: `${TRY_AGAIN}${query}`,
        cache: "no-store",
        headers: expect.objectContaining(APPLICATION_HEADERS),
        body: "",
      });
      expect(stopped.cookies).toEqual(FORGOTTEN);
    },
  );

  test.each([
    ["for what can be no prototype", "/pass?prototype=x", ""],
    ["with no challenge", `/pass?prototype=${HERO}`, `?prototype=${HERO}`],
  ])("has who asks for a pass %s try again", async (_, asked, query) => {
    const { visit } = setup();

    expect(await visit(asked)).toMatchObject({
      status: 303,
      location: `${TRY_AGAIN}${query}`,
      cookies: [],
    });
  });

  test("has who is stopped by something that breaks try again to get where they were going, and reports it", async () => {
    const down = new Error("down");
    const fails = { execute: () => Promise.reject(down) };
    const { visit, reported } = setup({
      beginSignIn: fails,
      completeSignIn: fails,
    });

    const answers = [
      await visit("/sign-in"),
      await visit("/sign-in?return=%2Fspaces"),
      await visit("/sign-in?return=%2Fspaces&choose-account"),
      await visit(ASKED),
      await visit("/sign-in/callback", WANTED),
      await visit("/sign-in/callback", PAGE),
      await visit("/sign-in/callback", CHOSEN),
    ];

    expect(answers.map(({ status }) => status)).toEqual(answers.map(() => 303));
    expect(answers.map(({ location }) => location)).toEqual([
      FAILED,
      `${FAILED}?return=%2Fspaces`,
      `${FAILED}?return=%2Fspaces&choose-account`,
      `${FAILED}?prototype=${HERO}`,
      `${FAILED}?prototype=${HERO}`,
      `${FAILED}?return=%2Fspaces%2Fabc%3Ftab%3D1`,
      `${FAILED}?return=%2Fspaces%2Fabc%3Ftab%3D1&choose-account`,
    ]);
    expect(reported).toEqual(answers.map(() => down));
  });
});

describe("changing account", () => {
  test("has the identity provider ask which account, and leaves the session open until one is proven", async () => {
    const asked: unknown[] = [];
    const identity = inMemoryIdentityProvider();
    const { get, session } = setup({
      beginSignIn: {
        execute(command) {
          asked.push(command);
          return identity.provider.begin(command.account);
        },
      },
    });
    const cookie = await session.cookie(guest);
    const token = present(tokenOf(cookie));

    const sent = await get("/sign-in?return=%2Fspaces&choose-account", cookie);
    await get("/sign-in?return=%2Fspaces", cookie);
    await get("/sign-in");
    await get(ASKED);

    expect(sent.status).toBe(303);
    expect(sent.cookies.slice(1)).toEqual([
      FORGET_WANTED,
      [...KEPT, "Max-Age=600", chosenPageWanted("/spaces")].sort(),
    ]);
    expect(asked).toEqual([
      { account: "chosen" },
      { account: "any" },
      { account: "any" },
      { account: "any" },
    ]);
    expect(await session.resolveSession.execute({ token })).toBe(guest);
  });
});
