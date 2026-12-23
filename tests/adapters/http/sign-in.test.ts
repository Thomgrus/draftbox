import { describe, expect, test } from "vitest";
import { signInPages } from "../../../src/adapters/http/sign-in.ts";
import { randomSessionTokens } from "../../../src/adapters/system/session-tokens.ts";
import { resolveSession } from "../../../src/application/resolve-session.ts";
import {
  beginSignIn,
  completeSignIn,
} from "../../../src/application/sign-in.ts";
import { parseSessionToken } from "../../../src/domain/session.ts";
import { inMemoryIdentityProvider } from "../../application/in-memory-identity-provider.ts";
import { inMemoryStore } from "../../application/in-memory-store.ts";
import { signIn } from "../../signed-in.ts";
import { APPLICATION_HEADERS } from "./expected-headers.ts";

const ORIGIN = "https://draftbox.example";
const guest = "guest@example.com";
const owner = "owner@example.com";

// What tells a browser to forget the transaction of its sign-in, in any
// order: the cookie emptied and already expired, with the path and the
// encryption its name demands.
const FORGET = ["Max-Age=0", "Path=/", "Secure", "__Host-sign-in="];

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
    clock,
  };
  const reported: unknown[] = [];
  const pages = signInPages({
    beginSignIn: beginSignIn(deps),
    completeSignIn: completeSignIn(deps),
    report: (error) => reported.push(error),
    ...overrides,
  });
  const resolve = resolveSession(deps);
  async function get(path: string, cookie?: string, method = "GET") {
    const response = await pages(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: cookie === undefined ? {} : { cookie },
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
  return {
    get,
    begun,
    who,
    reported,
    prove: identity.prove,
    decline: identity.decline,
    session: signIn(store.sessions, clock),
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
    expect(sent.cookies).toHaveLength(1);
    expect(sent.cookies[0]).toHaveLength(KEPT.length + 2);
    expect(sent.cookies[0]).toEqual(
      expect.arrayContaining([
        ...KEPT,
        "Max-Age=600",
        expect.stringMatching(/^__Host-sign-in=.+$/),
      ]),
    );
  });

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
    const [session, forgotten] = returned.cookies;
    expect(returned.cookies).toHaveLength(2);
    expect(session).toHaveLength(KEPT.length + 2);
    expect(session).toEqual(
      expect.arrayContaining([
        ...KEPT,
        "Max-Age=604800",
        expect.stringMatching(/^__Host-session=.+$/),
      ]),
    );
    expect(forgotten).toEqual(FORGET);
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
    expect(returned.cookies).toEqual([FORGET]);
  });

  test.each([
    ["no transaction", () => undefined],
    ["its transaction twice", (cookie: string) => `${cookie}; ${cookie}`],
    ["what is no transaction", () => "__Host-sign-in=a b"],
    ["a transaction under another name", (cookie: string) => `x${cookie}`],
  ])("does not take back a browser that keeps %s", async (_, spoil) => {
    const { get, begun, prove } = setup();
    const { url, cookie } = await begun();
    const back = await prove(url, { email: guest });

    const returned = await get(`/sign-in/callback?${back}`, spoil(cookie));

    expect(returned).toMatchObject({ status: 400, location: null });
    expect(returned.cookies).toEqual([FORGET]);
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
    expect(returned.cookies).toEqual([FORGET]);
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
