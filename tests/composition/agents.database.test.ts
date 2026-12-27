import { hash } from "node:crypto";
import { request } from "node:http";
import { inspect } from "node:util";
import { Pool } from "pg";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  inject,
  test,
  vi,
} from "vitest";
import { AuthorizationServerFailure } from "../../src/adapters/authorization-server/server.ts";
import {
  AUTHORIZATION,
  AUTHORIZATION_METADATA,
  TOKEN,
} from "../../src/adapters/http/authorization-addresses.ts";
import { listen } from "../../src/adapters/node/server.ts";
import {
  postgresAuthorizationAdapter,
  WITHOUT_UNSTORED_KINDS,
} from "../../src/adapters/postgres/authorization-adapter.ts";
import { postgresDatabase } from "../../src/adapters/postgres/database.ts";
import { postgresStore } from "../../src/adapters/postgres/store.ts";
import { agentAuthorization } from "../../src/composition/agents.ts";
import { parseConfig } from "../../src/composition/config.ts";
import { draftbox } from "../../src/composition/draftbox.ts";
import {
  APPLICATION_HEADERS,
  PAGE_HEADERS,
} from "../adapters/http/expected-headers.ts";
import { inMemoryIdentityProvider } from "../application/in-memory-identity-provider.ts";
import { inMemoryStore } from "../application/in-memory-store.ts";
import { freePort } from "../run-resources.ts";
import { unwrap } from "../unwrap.ts";

// The whole application on a server of Node, as an installation runs it
// behind what encrypts for it, with the authorization server on Postgres:
// what a client of OAuth and the browser of a person get from it.

const APP = "https://draftbox.example";
const MCP = `${APP}/mcp`;
const CLIENT = "https://agent.example/oauth/client.json";
const REDIRECT = "http://127.0.0.1:7777/callback";
const owner = "owner@example.com";
// What the server keeps in a browser: what it knows it by, a request that
// waits for an answer, and one to come back to.
const REMEMBERED = "__Host-authorization-session";
const QUESTION = "__Secure-authorization-question";
const RESUMED = "__Secure-authorization-resumed";
const VERIFIER = "v".repeat(43);
const CHALLENGE = hash("sha256", VERIFIER, "base64url");

const pool = new Pool({ connectionString: inject("databaseUrl") });
const database = postgresDatabase(pool);
const store = postgresStore(database);
const identity = inMemoryIdentityProvider();
const kept = postgresAuthorizationAdapter(database);
// The documents that clients publish, each at the address that is its id.
const documents = new Map<string, unknown>();

const configAt = (origin: string) =>
  unwrap(
    parseConfig({
      DRAFTBOX_ORIGIN: origin,
      DRAFTBOX_PROTOTYPES_DOMAIN: "prototypes.example",
      DRAFTBOX_CREATORS: owner,
      DATABASE_URL: inject("databaseUrl"),
      DRAFTBOX_STORAGE_ENDPOINT: "https://storage.example",
      DRAFTBOX_STORAGE_REGION: "region",
      DRAFTBOX_STORAGE_BUCKET: "bucket",
      DRAFTBOX_STORAGE_ACCESS_KEY_ID: "key-id",
      DRAFTBOX_STORAGE_SECRET_ACCESS_KEY: "key-secret",
      DRAFTBOX_OIDC_ISSUER: "https://accounts.example",
      DRAFTBOX_OIDC_CLIENT_ID: "client-id",
      DRAFTBOX_OIDC_CLIENT_SECRET: "client-secret",
    }),
  );
type Answer = {
  readonly status: number;
  readonly headers: Record<string, string | string[] | undefined>;
  readonly location: string;
  readonly body: string;
};

// Stands for the network between the server and the clients: the library
// reaches no address of this machine.
vi.stubGlobal("fetch", async (input: string | URL | Request) => {
  const document = documents.get(String(input));
  return document === undefined
    ? new Response(null, { status: 404 })
    : Response.json(document);
});

const stops: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

// The application as it listens, with what it reported and the routes it
// told of, and what a client that speaks in the clear to it gets, having
// named the host of the application as what encrypts in front of it would.
async function serverWith(overrides: {
  // Where the application answers, APP unless told.
  readonly origin?: string;
  // What the authorization server keeps things of a kind with.
  readonly storage?: (kind: string) => Partial<ReturnType<typeof kept>>;
}) {
  const { origin = APP } = overrides;
  const reported: unknown[] = [];
  const routed: string[] = [];
  const server = await agentAuthorization(
    origin,
    {
      store,
      authorization: {
        storage: (kind) => ({ ...kept(kind), ...overrides.storage?.(kind) }),
        features: WITHOUT_UNSTORED_KINDS,
      },
    },
    (error) => reported.push(error),
  );
  const app = draftbox(configAt(origin), {
    ...store,
    files: inMemoryStore().files,
    identity: identity.provider,
    authorizationServer: server,
    assets: new Map(),
    report: (error) => reported.push(error),
    ready: async () => true,
    routed: (route) => routed.push(route),
  });
  const port = await freePort();
  const { stop } = await listen(
    app,
    { host: "127.0.0.1", port },
    { grace: 1000, report: (error) => reported.push(error) },
  );
  stops.push(stop);
  function send(
    method: string,
    path: string,
    headers: Record<string, string>,
    body?: string,
  ): Promise<Answer> {
    return new Promise((resolve, reject) => {
      const sent = request(
        {
          host: "127.0.0.1",
          port,
          method,
          path,
          headers: { ...headers, host: new URL(origin).host },
        },
        (answer) => {
          let text = "";
          answer.setEncoding("utf8");
          answer.on("data", (chunk) => {
            text += chunk;
          });
          answer.on("end", () =>
            resolve({
              status: answer.statusCode ?? 0,
              headers: answer.headers,
              location: answer.headers.location ?? "",
              body: text,
            }),
          );
          answer.on("error", reject);
        },
      );
      sent.on("error", reject);
      sent.end(body);
    });
  }
  return { send, reported, routed };
}

let send: Awaited<ReturnType<typeof serverWith>>["send"];
let reported: unknown[];
let routed: string[];

afterAll(() => pool.end());

beforeEach(async () => {
  ({ send, reported, routed } = await serverWith({}));
  documents.clear();
  documents.set(CLIENT, {
    client_id: CLIENT,
    client_name: "Example Agent",
    application_type: "native",
    redirect_uris: ["http://127.0.0.1/callback"],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  });
  await pool.query(
    `TRUNCATE authorization_grants, authorization_tokens,
       authorization_sessions, sessions CASCADE`,
  );
});

// A browser: it keeps the cookies it is told to, each for the paths it is
// for, and shows them where they belong. Its requests reach the
// application of this run, until something routes them to another
// instance of it.
function browser(app = APP) {
  let reach = send;
  const jar = new Map<string, { value: string; path: string }>();
  function keep(set: readonly string[]) {
    for (const cookie of set) {
      const [pair = "", ...attributes] = cookie.split("; ");
      const name = pair.slice(0, pair.indexOf("="));
      const value = pair.slice(name.length + 1);
      const at = attributes.find((one) => /^path=/i.test(one));
      const path = at === undefined ? "/" : at.slice(5);
      // What a browser holds a name that begins so to, or takes nothing.
      const given = attributes.map((one) => one.toLowerCase());
      if (/^__(Host|Secure)-/.test(name)) expect(given).toContain("secure");
      if (name.startsWith("__Host-")) {
        expect(path).toBe("/");
        expect(given.filter((one) => one.startsWith("domain="))).toEqual([]);
      }
      if (value === "") jar.delete(`${name} ${path}`);
      else jar.set(`${name} ${path}`, { value, path });
    }
  }
  // What it shows at a path, as a Cookie header spells it.
  function cookiesFor(path: string) {
    const { pathname } = new URL(path, app);
    return [...jar]
      .filter(([, { path: at }]) => pathname.startsWith(at))
      .map(([key, { value }]) => `${key.split(" ", 1).join("")}=${value}`);
  }
  async function go(
    path: string,
    form?: Record<string, string>,
  ): Promise<Answer> {
    const cookies = cookiesFor(path);
    const answer = await reach(
      form === undefined ? "GET" : "POST",
      path.replace(app, ""),
      {
        ...(cookies.length > 0 && { cookie: cookies.join("; ") }),
        ...(form !== undefined && {
          origin: app,
          "content-type": "application/x-www-form-urlencoded",
        }),
      },
      form && new URLSearchParams(form).toString(),
    );
    keep([answer.headers["set-cookie"] ?? []].flat());
    return answer;
  }
  return {
    go,
    keep,
    routeTo(instance: typeof send) {
      reach = instance;
    },
    cookiesFor: (path: string) => cookiesFor(path).join("; "),
    // Follows where it is sent for as long as that is at the application.
    async follow(path: string): Promise<Answer> {
      let answer = await go(path);
      while (
        answer.status === 303 &&
        new URL(answer.location, app).origin === app
      ) {
        answer = await go(answer.location);
      }
      return answer;
    },
    // Signs in at the identity provider, from where the application sent
    // it there, and comes back.
    async signIn(sent: string, email: string) {
      const back = await identity.prove(sent, { email });
      return go(`/sign-in/callback?${back}`);
    },
    forget(name: string) {
      for (const key of jar.keys()) {
        if (key.startsWith(`${name} `)) jar.delete(key);
      }
    },
    names: () => [...jar.keys()],
  };
}

const asking = (overrides: Record<string, string> = {}) =>
  `${AUTHORIZATION}?${new URLSearchParams({
    client_id: CLIENT,
    redirect_uri: REDIRECT,
    response_type: "code",
    scope: "read publish",
    resource: MCP,
    state: "s1",
    code_challenge: CHALLENGE,
    code_challenge_method: "S256",
    ...overrides,
  })}`;

async function token(form: Record<string, string>) {
  const answer = await send(
    "POST",
    TOKEN,
    { "content-type": "application/x-www-form-urlencoded" },
    new URLSearchParams({ client_id: CLIENT, ...form }).toString(),
  );
  return { ...answer, json: JSON.parse(answer.body) };
}

// Goes from the address a client sent the browser to, to the page that
// asks, signing in on the way as someone when the application asks to.
async function asked(
  person: ReturnType<typeof browser>,
  as: string,
  overrides?: Record<string, string>,
) {
  const sent = await person.follow(asking(overrides));
  if (!sent.location.startsWith("memory:")) return sent;
  const back = await person.signIn(sent.location, as);
  return person.follow(back.location);
}

// What the page that asks sends its form to.
const formOf = (page: Answer) =>
  /<form class="choice" method="post" action="([^"]+)"/.exec(page.body)?.[1] ??
  "";

// Where the page that answers a form sends the browser on to by itself.
const nextOf = (page: Answer) =>
  /<meta http-equiv="refresh" content="0; url=([^"]+)"/.exec(page.body)?.[1] ??
  "";

// Answers the page that asks, and goes on to where the client is sent.
async function decided(
  person: ReturnType<typeof browser>,
  page: Answer,
  decision: "allow" | "refuse",
) {
  const answered = await person.go(formOf(page), { decision });
  return person.follow(nextOf(answered));
}

// What the client is sent, at the address it asked for.
function sentTo(answer: Answer) {
  const url = new URL(answer.location);
  const sent = url.searchParams;
  return {
    status: answer.status,
    at: `${url.origin}${url.pathname}`,
    code: sent.get("code"),
    error: sent.get("error"),
    state: sent.get("state"),
    iss: sent.get("iss"),
  };
}

// A client whose document says this, at an address of its own: the
// server reads the document of a client once and remembers it.
let clients = 0;
function clientWith(properties: Record<string, unknown>) {
  clients += 1;
  const id = `https://agent.example/clients/${clients}.json`;
  documents.set(id, { client_id: id, ...properties });
  return id;
}

const exchange = (code: string) =>
  token({
    grant_type: "authorization_code",
    code,
    code_verifier: VERIFIER,
    redirect_uri: REDIRECT,
  });

const refresh = (refresh_token: string) =>
  token({ grant_type: "refresh_token", refresh_token });

// Has someone connect the client, and gives the tokens it gets.
async function connected(
  as: string,
  person = browser(),
  overrides?: Record<string, string>,
) {
  const page = await asked(person, as, overrides);
  const { code } = sentTo(await decided(person, page, "allow"));
  const tokens = await exchange(code ?? "");
  expect(tokens.status).toBe(200);
  return tokens.json;
}

async function stored(kind: string) {
  const { rows } = await pool.query(
    `SELECT payload, expires_at FROM authorization_tokens
       WHERE kind = $1 ORDER BY expires_at`,
    [kind],
  );
  return rows;
}

async function grants() {
  const { rows } = await pool.query(
    "SELECT id, payload, expires_at FROM authorization_grants",
  );
  return rows;
}

const closeSessions = () => pool.query("TRUNCATE sessions CASCADE");

describe("what the authorization server tells of itself", () => {
  test("tells a client where to ask and what it takes, under the name of the application, and nothing of what it does not do", async () => {
    const answer = await send("GET", AUTHORIZATION_METADATA, {});

    expect(answer.status).toBe(200);
    expect(JSON.parse(answer.body)).toEqual({
      issuer: APP,
      authorization_endpoint: `${APP}/oauth/authorize`,
      token_endpoint: `${APP}/oauth/token`,
      scopes_supported: ["read", "publish", "delete"],
      response_types_supported: ["code"],
      response_modes_supported: ["query"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      token_endpoint_auth_methods_supported: ["none"],
      code_challenge_methods_supported: ["S256"],
      authorization_response_iss_parameter_supported: true,
      client_id_metadata_document_supported: true,
    });
    expect(answer.headers).toMatchObject(APPLICATION_HEADERS);
  });

  test("names the application whatever host and scheme a request claims to have come by", async () => {
    const answer = await send("GET", AUTHORIZATION_METADATA, {
      "x-forwarded-host": "elsewhere.example",
      "x-forwarded-proto": "http",
    });

    expect(JSON.parse(answer.body)).toMatchObject({
      issuer: APP,
      token_endpoint: `${APP}/oauth/token`,
    });
  });

  test.each([
    ["as an OpenID provider", "GET", "/.well-known/openid-configuration"],
    ["with its keys", "GET", "/oauth/jwks"],
    ["to a client that registers", "POST", "/oauth/reg"],
    ["to a device", "POST", "/oauth/device/auth"],
    ["about a token", "POST", "/oauth/token/introspection"],
    ["to revoke a token", "POST", "/oauth/token/revocation"],
    ["to a pushed request", "POST", "/oauth/request"],
    ["about who a token is of", "GET", "/oauth/me"],
    ["to end what it remembers of a browser", "GET", "/oauth/session/end"],
  ])("does not answer %s", async (_, method, path) => {
    const answer = await send(method, path, {});

    expect(answer.status).toBe(404);
  });

  test("writes nothing on the console when it starts", async () => {
    const said = [
      vi.spyOn(console, "info").mockImplementation(() => {}),
      vi.spyOn(console, "warn").mockImplementation(() => {}),
    ];

    await serverWith({});

    expect(said.flatMap((spy) => spy.mock.calls)).toEqual([]);
    vi.restoreAllMocks();
  });
});

describe("connecting an agent", () => {
  test("sends who is not signed in to sign in, then asks them, and gives the client that proves it began the request tokens for /mcp alone", async () => {
    const person = browser();

    const first = await person.follow(asking());
    const back = await person.signIn(first.location, owner);
    const page = await person.follow(back.location);
    const sent = sentTo(await decided(person, page, "allow"));
    const tokens = await exchange(sent.code ?? "");

    expect(first.location).toMatch(/^memory:sign-in/);
    expect(page.status).toBe(200);
    expect(sent).toEqual({
      status: 303,
      at: REDIRECT,
      code: expect.stringMatching(/^[\w-]{43}$/),
      error: null,
      state: "s1",
      iss: APP,
    });
    expect(tokens).toMatchObject({
      status: 200,
      json: {
        token_type: "Bearer",
        expires_in: 900,
        scope: "read publish",
        // Not a token that tells anything by itself.
        access_token: expect.stringMatching(/^[\w-]{43}$/),
        refresh_token: expect.stringMatching(/^[\w-]{43}$/),
      },
    });
    expect(tokens.json).not.toHaveProperty("id_token");
    expect(tokens.headers).toMatchObject({
      ...APPLICATION_HEADERS,
      "cache-control": "no-store",
    });
    expect(await stored("AccessToken")).toMatchObject([
      {
        payload: {
          aud: MCP,
          scope: "read publish",
          accountId: owner,
          clientId: CLIENT,
        },
      },
    ]);
    expect(reported).toEqual([]);
  });

  test("shows who asks as far as it is known, where the answer goes, what is asked and as whom, with two answers of the same weight", async () => {
    const page = await asked(browser(), owner);

    expect(page.headers).toMatchObject({
      ...PAGE_HEADERS,
      "cache-control": "no-store",
    });
    expect(page.body).toContain("<bdi>Example Agent</bdi>");
    expect(page.body).toContain("Nothing vouches for this name");
    expect(page.body).toContain("<dd>agent.example</dd>");
    expect(page.body).toContain("<dd>127.0.0.1:7777</dd>");
    expect(page.body).toContain(`<dd>${owner}</dd>`);
    expect(page.body).toContain("an application on this computer");
    expect(page.body).toContain("<li>See your spaces");
    expect(page.body).toContain("<li>Create prototypes and publish");
    expect(page.body).toContain("for 30 days at most");
    expect(
      [
        ...page.body.matchAll(/<button class="([^"]*)"[^>]*name="decision"/g),
      ].map(([, weight]) => weight),
    ).toEqual(["button", "button"]);
  });

  test("tells the client that it was refused, and gives it nothing", async () => {
    const person = browser();
    const page = await asked(person, owner);

    const sent = sentTo(await decided(person, page, "refuse"));

    expect(sent).toMatchObject({
      status: 303,
      at: REDIRECT,
      error: "access_denied",
      state: "s1",
      iss: APP,
    });
    expect(sent.code).toBeNull();
    expect(await grants()).toEqual([]);
  });

  test("asks again each time, whatever was allowed before on the same browser", async () => {
    const person = browser();
    await connected(owner, person);

    const again = await person.follow(asking());

    expect(again.status).toBe(200);
    expect(formOf(again)).not.toBe("");
    expect(await grants()).toHaveLength(1);
    await decided(person, again, "allow");
    expect(await grants()).toHaveLength(2);
  });

  test("asks again a client that asks for no question, whatever was allowed before, by refusing it", async () => {
    const person = browser();
    await connected(owner, person);

    const sent = sentTo(await person.follow(asking({ prompt: "none" })));

    expect(sent).toMatchObject({
      at: REDIRECT,
      code: null,
      error: "interaction_required",
    });
    expect(await grants()).toHaveLength(1);
  });

  test("tells a client that asks for no question that nobody is signed in", async () => {
    const answer = await browser().follow(asking({ prompt: "none" }));

    expect(new URL(answer.location).searchParams.get("error")).toBe(
      "interaction_required",
    );
    expect(new URL(answer.location).searchParams.get("error_description")).toBe(
      "the person is not signed in at the application",
    );
  });

  test("asks whoever is signed in, for a client that asks for them to sign in first", async () => {
    const person = browser();
    await connected(owner, person);

    const page = await person.follow(asking({ prompt: "login" }));
    const sent = sentTo(await decided(person, page, "allow"));

    expect(page.body).toContain(`<dd>${owner}</dd>`);
    expect(await exchange(sent.code ?? "")).toMatchObject({ status: 200 });
  });

  test("lets someone answer two requests that wait at once on their browser", async () => {
    const person = browser();
    const first = await asked(person, owner);
    const second = await person.follow(asking({ state: "s2" }));

    const one = sentTo(await decided(person, first, "allow"));
    const two = sentTo(await decided(person, second, "allow"));

    expect(one).toMatchObject({ state: "s1", error: null });
    expect(two).toMatchObject({ state: "s2", error: null });
    expect(await exchange(one.code ?? "")).toMatchObject({ status: 200 });
    expect(await exchange(two.code ?? "")).toMatchObject({ status: 200 });
  });

  test("goes on with a request that waited while someone else connected an agent on the same browser", async () => {
    const person = browser();
    const waiting = await person.follow(asking());
    // Where the first request waits for someone to sign in.
    const [question] = person
      .names()
      .filter((name) => name.startsWith(`${QUESTION} /agents/`))
      .map((name) => name.slice(`${QUESTION} `.length));
    await connected("guest@example.com", person);
    person.forget("__Host-session");
    const signing = await person.follow("/sign-in");
    await person.signIn(signing.location, owner);

    const page = await person.follow(question ?? "");
    const { code } = sentTo(await decided(person, page, "allow"));

    expect(waiting.location).toMatch(/^memory:sign-in/);
    expect(page.body).toContain(`<dd>${owner}</dd>`);
    expect(await exchange(code ?? "")).toMatchObject({ status: 200 });
  });

  test("goes on whichever instance of the application answers each step", async () => {
    const other = await serverWith({});
    const person = browser();
    const elsewhere = [other.send, send];
    // Each step on another instance than the one before it.
    const next = () => {
      const [to = send] = elsewhere;
      elsewhere.reverse();
      person.routeTo(to);
    };

    let answer = await person.go(asking());
    const steps: string[] = [];
    while (!answer.location.startsWith(REDIRECT)) {
      next();
      steps.push(answer.location);
      if (answer.location.startsWith("memory:")) {
        answer = await person.signIn(answer.location, owner);
      } else if (answer.status === 200) {
        const on = nextOf(answer);
        answer =
          on === ""
            ? await person.go(formOf(answer), { decision: "allow" })
            : await person.go(on);
      } else {
        answer = await person.go(answer.location);
      }
    }
    const tokens = JSON.parse(
      (
        await other.send(
          "POST",
          TOKEN,
          { "content-type": "application/x-www-form-urlencoded" },
          new URLSearchParams({
            client_id: CLIENT,
            grant_type: "authorization_code",
            code: sentTo(answer).code ?? "",
            code_verifier: VERIFIER,
            redirect_uri: REDIRECT,
          }).toString(),
        )
      ).body,
    );

    expect(steps.length).toBeGreaterThan(6);
    expect(await refresh(tokens.refresh_token)).toMatchObject({ status: 200 });
    expect(other.reported).toEqual([]);
    expect(reported).toEqual([]);
  });

  test("keeps what it gives a browser from scripts, from other sites and from the clear", async () => {
    const person = browser();
    const cookies: string[] = [];
    const page = await asked(person, owner);
    for (const answer of [
      await person.go(asking()),
      await person.go(formOf(page), { decision: "allow" }),
    ]) {
      cookies.push(...[answer.headers["set-cookie"] ?? []].flat());
      if (nextOf(answer) !== "") {
        const on = await person.go(nextOf(answer));
        cookies.push(...[on.headers["set-cookie"] ?? []].flat());
      }
    }

    const attributes = cookies.map((cookie) =>
      cookie.toLowerCase().split("; ").slice(1),
    );
    expect(cookies.length).toBeGreaterThan(2);
    for (const each of attributes) {
      expect(each).toEqual(
        expect.arrayContaining(["secure", "httponly", "samesite=lax"]),
      );
    }
    expect(
      new Set(person.names().map((name) => name.split(" ", 1)[0])),
    ).toEqual(new Set(["__Host-session", REMEMBERED, QUESTION, RESUMED]));
  });

  test("connects one where this computer talks to itself in the clear, with the same cookies", async () => {
    const origin = "http://draftbox.localhost:8080";
    const local = await serverWith({ origin });
    const person = browser(origin);
    person.routeTo(local.send);

    const page = await asked(person, owner, { resource: `${origin}/mcp` });
    const sent = await decided(person, page, "allow");

    // Each was taken for its name, as a browser takes it: with secure.
    expect(person.names().join()).toContain(QUESTION);
    expect(sentTo(sent)).toMatchObject({
      at: REDIRECT,
      code: expect.stringMatching(/^[\w-]{43}$/),
      iss: origin,
    });
    expect(local.reported).toEqual([]);
  });

  test("gives one code for an answer, and tells who comes back for another that the request is over", async () => {
    const person = browser();
    const page = await asked(person, owner);
    const answered = await person.go(formOf(page), { decision: "allow" });

    const first = await person.go(nextOf(answered));
    const second = await person.follow(nextOf(answered));

    const { code } = sentTo(first);
    expect(second.status).toBe(400);
    expect(second.body).toContain("the request is over");
    expect(second.body).not.toContain(code);
    expect(await grants()).toHaveLength(1);
    // The first is none the worse for it.
    expect(await exchange(code ?? "")).toMatchObject({ status: 200 });
    expect(reported).toEqual([]);
  });

  test("leaves the browser to open an application at a click, with no code in the page", async () => {
    const redirect_uri = "com.example.agent:/callback";
    const client_id = clientWith({
      application_type: "native",
      redirect_uris: [redirect_uri],
    });
    const person = browser();
    const page = await asked(person, owner, { client_id, redirect_uri });

    const answered = await person.go(formOf(page), { decision: "allow" });
    const [, link = ""] =
      /<a class="button" href="([^"]+)">/.exec(answered.body) ?? [];
    const sent = await person.go(link);

    expect(nextOf(answered)).toBe("");
    expect(link).toMatch(`${APP}${AUTHORIZATION}/`);
    expect(sent.location).toMatch(/^com\.example\.agent:\/callback\?code=/);
  });

  test("sends who signed out since to sign in, whatever the server remembers of the browser", async () => {
    const person = browser();
    await connected(owner, person);
    await closeSessions();

    const again = await person.follow(asking());

    expect(again.location).toMatch(/^memory:sign-in/);
    expect(person.names()).toContain(`${REMEMBERED} /`);
  });

  test("connects the agent for who is signed in now, on a browser that someone else connected one on", async () => {
    const person = browser();
    const first = await connected(owner, person);
    person.forget("__Host-session");

    const second = await connected("guest@example.com", person);

    expect(await stored("AccessToken")).toMatchObject([
      { payload: { accountId: owner } },
      { payload: { accountId: "guest@example.com" } },
    ]);
    // What the first person gave lives on.
    expect(await refresh(first.refresh_token)).toMatchObject({ status: 200 });
    expect(second.scope).toBe("read publish");
  });

  test("gives nothing when the person signs out between their answer and the code, until they sign in again", async () => {
    const person = browser();
    const page = await asked(person, owner);
    const answered = await person.go(formOf(page), { decision: "allow" });
    await closeSessions();

    const sent = await person.follow(nextOf(answered));

    expect(sent.location).toMatch(/^memory:sign-in/);
    expect(await grants()).toEqual([]);
    // Signed in again, they are who answered: the client gets its code.
    const back = await person.signIn(sent.location, owner);
    const { code } = sentTo(await person.follow(back.location));
    expect(await exchange(code ?? "")).toMatchObject({ status: 200 });
    expect(await grants()).toHaveLength(1);
  });

  test("gives nothing when someone else is signed in between the answer and the code, and takes them for no one that the request is put to", async () => {
    const person = browser();
    const page = await asked(person, owner);
    const answered = await person.go(formOf(page), { decision: "allow" });
    person.forget("__Host-session");
    const other = await person.follow("/sign-in");
    await person.signIn(other.location, "guest@example.com");

    const sent = await person.follow(nextOf(answered));

    expect(sent.status).toBe(400);
    expect(sent.body).toContain("This request cannot go on");
    expect(await grants()).toEqual([]);
  });

  test("shows the question at its own address and at no other", async () => {
    const person = browser();
    const page = await asked(person, owner);

    const elsewhere = await send("GET", "/agents/requests/another", {
      cookie: person.cookiesFor(formOf(page)),
    });

    expect(elsewhere.status).toBe(404);
    expect(elsewhere.body).not.toContain("Example Agent");
  });

  test("takes no answer from who is not signed in, and sends them to sign in and back to the question", async () => {
    const person = browser();
    const page = await asked(person, owner);
    await closeSessions();

    const answered = await person.go(formOf(page), { decision: "allow" });

    expect(answered.status).toBe(200);
    expect(nextOf(answered)).toBe(
      `/sign-in?return=${encodeURIComponent(formOf(page))}`,
    );
    expect(await grants()).toEqual([]);
  });

  test("takes no answer from someone else than who the question was put to", async () => {
    const person = browser();
    const page = await asked(person, owner);
    person.forget("__Host-session");
    const other = await person.follow("/sign-in");
    await person.signIn(other.location, "guest@example.com");

    const shown = await person.go(formOf(page));
    const answered = await person.go(formOf(page), { decision: "allow" });

    expect(shown.status).toBe(404);
    expect(shown.body).not.toContain("Example Agent");
    expect(answered.status).toBe(404);
    expect(await grants()).toEqual([]);
  });

  test("shows the question to the browser that the request began in and to no other", async () => {
    const person = browser();
    const page = await asked(person, owner);
    const other = browser();
    const elsewhere = await other.follow("/sign-in");
    await other.signIn(elsewhere.location, owner);

    const shown = await other.go(formOf(page));
    const answered = await other.go(formOf(page), { decision: "allow" });

    expect(shown.status).toBe(404);
    expect(shown.body).toContain("This request cannot go on");
    expect(shown.body).not.toContain("Example Agent");
    expect(answered.status).toBe(404);
    expect(await grants()).toEqual([]);
  });

  test("answers with a page that goes on within the application by itself, and tells nothing of what was given", async () => {
    const person = browser();
    const page = await asked(person, owner);

    const answered = await person.go(formOf(page), { decision: "allow" });
    const sent = await person.go(nextOf(answered));

    expect(answered.status).toBe(200);
    expect(answered.headers).toMatchObject({
      ...PAGE_HEADERS,
      "cache-control": "no-store",
    });
    expect(answered.headers).not.toHaveProperty("location");
    expect(nextOf(answered)).toMatch(`${APP}${AUTHORIZATION}/`);
    // The code is made by what comes next, which no page tells of.
    expect(sentTo(sent)).toMatchObject({ at: REDIRECT, error: null });
    expect(sent.headers).toMatchObject({ "referrer-policy": "no-referrer" });
  });

  test("gives nothing for an answer of someone else whose cookies were planted in the browser of the person", async () => {
    const rogue = browser();
    const theirs = await asked(rogue, "guest@example.com");
    const answered = await rogue.go(formOf(theirs), { decision: "allow" });
    const on = nextOf(answered);
    const person = browser();
    const signing = await person.follow("/sign-in");
    await person.signIn(signing.location, owner);

    // All but what no other host can plant.
    const planted = rogue
      .cookiesFor(on)
      .split("; ")
      .filter((cookie) => !cookie.startsWith("__Host-"));
    person.keep(planted.map((cookie) => `${cookie}; Path=/; Secure`));
    const sent = await person.follow(on);

    expect(planted).toHaveLength(1);
    expect(sent.status).toBe(400);
    expect(sent.body).toContain("This request cannot go on");
    expect(await grants()).toEqual([]);
  });

  describe("whose document cannot be read any more", () => {
    // Someone at the question, on an instance that has not read it.
    async function waiting() {
      const person = browser();
      const page = await asked(person, owner);
      const other = await serverWith({});
      documents.clear();
      person.routeTo(other.send);
      return { person, page, other };
    }

    test("is a request that cannot go on, and no failure of the application", async () => {
      const { person, page, other } = await waiting();

      const shown = await person.go(formOf(page));

      expect(shown.status).toBe(400);
      expect(shown.body).toContain("This request cannot go on");
      expect(other.reported).toEqual([]);
    });

    test("is a client that is refused all the same", async () => {
      const { person, page, other } = await waiting();

      const answered = await person.go(formOf(page), { decision: "refuse" });
      const sent = await person.follow(nextOf(answered));

      expect(answered.status).toBe(200);
      expect(sent.body).toContain("This request cannot go on");
      expect(await grants()).toEqual([]);
      expect(other.reported).toEqual([]);
    });
  });

  test("takes one answer to a question", async () => {
    const person = browser();
    const page = await asked(person, owner);
    await decided(person, page, "allow");

    const again = await person.go(formOf(page), { decision: "allow" });

    expect(again.status).toBe(404);
    expect(await grants()).toHaveLength(1);
  });

  test("takes no answer that a page of another origin has the browser send", async () => {
    const person = browser();
    const page = await asked(person, owner);

    const answered = await send(
      "POST",
      formOf(page),
      {
        cookie: person.cookiesFor(formOf(page)),
        origin: "https://p1aaaaaaaaaa.prototypes.example",
        "content-type": "application/x-www-form-urlencoded",
      },
      "decision=allow",
    );

    expect(answered.status).toBe(403);
    expect(await grants()).toEqual([]);
  });

  test.each([
    ["by its name", "http://localhost:7777/callback", "localhost:7777"],
    ["by its address", "http://127.0.0.1:7777/callback", "127.0.0.1:7777"],
    ["by its address of IPv6", "http://[::1]:7777/callback", "[::1]:7777"],
    ["by another of its names", "http://a.localhost/callback", "a.localhost"],
    ["by its whole name", "http://localhost./callback", "localhost."],
    ["by another of its addresses", "http://127.8.9.1/callback", "127.8.9.1"],
    [
      "by its address of IPv4 within one of IPv6",
      "http://[::ffff:127.0.0.1]/callback",
      "[::ffff:7f00:1]",
    ],
    [
      "by the address of no host",
      "http://0.0.0.0:7777/callback",
      "0.0.0.0:7777",
    ],
    ["by the address of no host in IPv6", "http://[::]/callback", "[::]"],
    [
      "by a scheme that it answers to",
      "com.example.agent:/callback",
      "com.example.agent:",
    ],
    [
      "by a scheme that it answers to, whatever host follows",
      "com.example.agent://agent.example/callback",
      "com.example.agent:",
    ],
  ])(
    "warns of an application on this computer that is named %s",
    async (_, redirect, host) => {
      const local = clientWith({
        // The library takes an address of a client that says it runs on a
        // computer for fewer of these.
        application_type: redirect.startsWith("http:") ? "web" : "native",
        redirect_uris: [redirect],
      });

      const page = await asked(browser(), owner, {
        client_id: local,
        redirect_uri: redirect,
      });

      expect(page.body).toContain(`<dd>${host}</dd>`);
      expect(page.body).toContain("an application on this computer");
    },
  );

  test.each([
    ["agent.example"],
    ["localhost.agent.example"],
    ["mylocalhost"],
    ["203.0.113.7"],
    ["[2001:db8::1]"],
  ])(
    "warns of no application on this computer when the answer goes to %s",
    async (host) => {
      const redirect_uri = `https://${host}/callback`;
      const site = clientWith({ redirect_uris: [redirect_uri] });

      const page = await asked(browser(), owner, {
        client_id: site,
        redirect_uri,
      });

      expect(page.body).toContain(`<dd>${host}</dd>`);
      expect(page.body).not.toContain("on this computer");
    },
  );

  test.each([
    ["none", undefined],
    ["one with a line break", "Example\nAgent"],
    ["one that nobody can see", "\u200d"],
    ["one of 101 characters", "a".repeat(101)],
  ])("shows no name of a client that gives %s", async (_, name) => {
    const site = clientWith({
      client_name: name,
      redirect_uris: ["https://agent.example/callback"],
    });

    const page = await asked(browser(), owner, {
      client_id: site,
      redirect_uri: "https://agent.example/callback",
    });

    expect(page.body).toContain("It gives no name that can be shown.");
    expect(page.body).not.toContain("<bdi>");
  });

  test("asks in French who reads French", async () => {
    const person = browser();
    person.keep(["__Host-language=fr; Path=/; Secure"]);

    const page = await asked(person, owner);

    expect(page.body).toContain('<html lang="fr"');
    expect(page.body).toContain("Autoriser une application");
    expect(page.body).toContain("pendant 30 jours au plus");
    expect(page.body).toContain(">Autoriser</button>");
    expect(page.body).toContain(">Refuser</button>");
  });
});

describe("what a client may ask for", () => {
  test("gives reading alone to a client that asks for reading and deleting, and tells it so", async () => {
    const person = browser();
    const page = await asked(person, owner, { scope: "read delete" });

    const { code } = sentTo(await decided(person, page, "allow"));
    const tokens = await exchange(code ?? "");

    expect(page.body).toContain("<li>See your spaces");
    expect(page.body).not.toContain("<li>Create prototypes");
    expect(tokens.json.scope).toBe("read");
    expect(await grants()).toMatchObject([
      { payload: { resources: { [MCP]: "read" } } },
    ]);
  });

  test.each([
    ["deleting alone", "delete"],
    ["a scope there is not", "admin"],
    ["an ID token alone", "openid"],
  ])(
    "tells a client that asks for %s that it asks for what it cannot have, before anyone is asked anything",
    async (_, scope) => {
      const answer = await browser().go(asking({ scope }));

      expect(sentTo(answer)).toMatchObject({
        status: 303,
        at: REDIRECT,
        error: "invalid_scope",
        state: "s1",
        iss: APP,
      });
      expect(
        new URL(answer.location).searchParams.get("error_description"),
      ).toBe("none of the scopes asked for can be given");
    },
  );

  test.each([
    ["scopes there are", "read publish"],
    ["fewer than it asks for", "read"],
    ["more than a consent gives", "read publish delete"],
    ["those of other servers", "openid offline_access mcp:tools"],
  ])(
    "gives a client what its request asks for, whose document tells %s",
    async (_, scope) => {
      const client_id = clientWith({
        application_type: "native",
        redirect_uris: [REDIRECT],
        scope,
      });
      const person = browser();

      const asks = { client_id, scope: "read publish delete" };
      const page = await asked(person, owner, asks);
      await decided(person, page, "allow");

      expect(page.body).toContain("<li>See your spaces");
      expect(page.body).toContain("<li>Create prototypes");
      expect(await grants()).toMatchObject([
        { payload: { resources: { [MCP]: "read publish" } } },
      ]);
    },
  );

  test("gives what it gives to a client that also asks for an ID token, which it gets none of", async () => {
    const tokens = await connected(owner, browser(), { scope: "openid read" });

    expect(tokens.scope).toBe("read");
    expect(tokens).not.toHaveProperty("id_token");
  });

  test.each([
    ["that runs on a computer", { application_type: "native" }],
    ["that is a site", { application_type: "web" }],
  ])(
    "asks for reading alone for a client %s and names no scope",
    async (_, properties) => {
      const client_id = clientWith({
        redirect_uris: [REDIRECT],
        ...properties,
      });
      const person = browser();

      const page = await asked(person, owner, { client_id, scope: "" });
      const { code } = sentTo(await decided(person, page, "allow"));
      const tokens = await token({
        client_id,
        grant_type: "authorization_code",
        code: code ?? "",
        code_verifier: VERIFIER,
        redirect_uri: REDIRECT,
      });

      expect(page.body).toContain("<li>See your spaces");
      expect(page.body).not.toContain("<li>Create prototypes");
      expect(tokens.json.scope).toBe("read");
    },
  );

  test("gives what it gives to a client that also asks to work with nobody there, which every agent may", async () => {
    const tokens = await connected(owner, browser(), {
      scope: "read offline_access",
    });

    expect(tokens).toMatchObject({
      scope: "read",
      refresh_token: expect.stringMatching(/^[\w-]{43}$/),
    });
  });

  test("refuses a request for another resource than /mcp", async () => {
    const sent = sentTo(
      await browser().follow(asking({ resource: `${APP}/api` })),
    );

    expect(sent).toMatchObject({ at: REDIRECT, error: "invalid_target" });
  });

  test("gives tokens for /mcp to a client that names no resource", async () => {
    const person = browser();
    const unnamed = asking().replace(/&resource=[^&]*/, "");
    const first = await person.follow(unnamed);
    const back = await person.signIn(first.location, owner);
    const page = await person.follow(back.location);
    const { code } = sentTo(await decided(person, page, "allow"));

    const tokens = await exchange(code ?? "");

    expect(tokens.status).toBe(200);
    expect(await stored("AccessToken")).toMatchObject([
      { payload: { aud: MCP } },
    ]);
  });

  test("refuses a request that does not prove later who began it", async () => {
    const sent = sentTo(
      await browser().follow(
        asking({ code_challenge: "", code_challenge_method: "" }),
      ),
    );

    expect(sent).toMatchObject({ at: REDIRECT, error: "invalid_request" });
  });

  test("refuses a code to who cannot prove it began the request", async () => {
    const person = browser();
    const page = await asked(person, owner);
    const { code } = sentTo(await decided(person, page, "allow"));

    const tokens = await token({
      grant_type: "authorization_code",
      code: code ?? "",
      code_verifier: "w".repeat(43),
      redirect_uri: REDIRECT,
    });

    expect(tokens).toMatchObject({
      status: 400,
      json: { error: "invalid_grant" },
    });
  });

  test("sends no answer to an address that the document of the client does not have, and tells the browser so on a page of the application", async () => {
    const person = browser();

    const sent = await person.go(
      asking({ redirect_uri: "https://elsewhere.example/callback" }),
    );
    const page = await person.follow(sent.location);

    expect(sent).toMatchObject({ status: 303, location: "/agents/requests" });
    expect(page.status).toBe(400);
    expect(page.body).toContain("This request cannot go on");
    expect(page.headers).toMatchObject(PAGE_HEADERS);
  });

  test("takes an address of this computer at any port for a client that runs there, and none for one that does not", async () => {
    const native = await browser().follow(
      asking({ redirect_uri: "http://127.0.0.1:50123/callback" }),
    );
    const site = clientWith({
      redirect_uris: ["http://127.0.0.1/callback"],
    });
    const web = await browser().go(
      asking({
        client_id: site,
        redirect_uri: "http://127.0.0.1:50123/callback",
      }),
    );

    expect(native.location).toMatch(/^memory:sign-in/);
    expect(web.location).toBe("/agents/requests");
  });

  test.each([
    [
      "that would prove itself with a key",
      { token_endpoint_auth_method: "private_key_jwt", jwks: { keys: [] } },
    ],
    ["that would prove itself with a secret", { client_secret: "secret" }],
    ["that asks for a token without a code", { response_types: ["token"] }],
    ["of another address", { client_id: "https://agent.example/other.json" }],
  ])("refuses a client whose document is one %s", async (_, properties) => {
    const client = clientWith({ redirect_uris: [REDIRECT], ...properties });

    const sent = await browser().go(asking({ client_id: client }));

    expect(sent).toMatchObject({ status: 303, location: "/agents/requests" });
  });

  test.each([
    ["a name that is no address", "agent"],
    ["an address that is not encrypted", "http://agent.example/client.json"],
    ["the address of the application", APP],
    ["an address with no document", "https://agent.example/none.json"],
  ])("refuses a client known by %s", async (_, id) => {
    const sent = await browser().go(asking({ client_id: id }));

    expect(sent).toMatchObject({ status: 303, location: "/agents/requests" });
  });
});

describe("the tokens of an agent", () => {
  test("replaces a refresh token each time it is used, by one that ends when the first would have, with the grant", async () => {
    const first = await connected(owner);

    const second = await refresh(first.refresh_token);
    const third = await refresh(second.json.refresh_token);

    expect(second.json.refresh_token).not.toBe(first.refresh_token);
    expect(third).toMatchObject({
      status: 200,
      json: { scope: "read publish", expires_in: 900 },
    });
    const [grant] = await grants();
    const kept = await stored("RefreshToken");
    // Thirty days, as decided.
    expect(grant.payload.exp - grant.payload.iat).toBe(30 * 24 * 60 * 60);
    expect(kept.map(({ payload }) => payload.exp)).toEqual([
      grant.payload.exp,
      grant.payload.exp,
      grant.payload.exp,
    ]);
  });

  test("end with the grant, an access token too when less than its own time is left", async () => {
    const first = await connected(owner);
    // A grant of thirty days, a minute before its end.
    await pool.query(
      `UPDATE authorization_grants SET
         payload = payload || jsonb_build_object('exp',
           floor(extract(epoch FROM now()))::integer + 60),
         expires_at = now() + interval '60 seconds'`,
    );

    const second = await refresh(first.refresh_token);

    const [grant] = await grants();
    const kept = await stored("AccessToken");
    expect(second.status).toBe(200);
    expect(second.json.expires_in).toBeLessThanOrEqual(60);
    expect(second.json.expires_in).toBeGreaterThan(50);
    expect(kept.map(({ payload }) => payload.exp)).toContain(grant.payload.exp);
  });

  test("are refused as those of a grant that is over when it ends while they are made", async () => {
    const first = await connected(owner);
    const [grant] = await grants();
    const slow = await serverWith({
      storage: (kind) =>
        kind === "RefreshToken"
          ? {
              // The last step before the tokens are made.
              async consume(id) {
                await kept(kind).consume(id);
                vi.spyOn(Date, "now").mockReturnValue(grant.payload.exp * 1000);
              },
            }
          : {},
    });

    const answer = await slow.send(
      "POST",
      TOKEN,
      { "content-type": "application/x-www-form-urlencoded" },
      new URLSearchParams({
        client_id: CLIENT,
        grant_type: "refresh_token",
        refresh_token: first.refresh_token,
      }).toString(),
    );
    vi.restoreAllMocks();

    expect(answer.status).toBe(400);
    expect(JSON.parse(answer.body)).toMatchObject({ error: "invalid_grant" });
    expect(slow.reported).toEqual([]);
  });

  test("ends the grant when a refresh token that was used comes back", async () => {
    const first = await connected(owner);
    const second = await refresh(first.refresh_token);

    const replayed = await refresh(first.refresh_token);

    expect(replayed).toMatchObject({
      status: 400,
      json: { error: "invalid_grant" },
    });
    expect(await refresh(second.json.refresh_token)).toMatchObject({
      status: 400,
    });
    expect(await grants()).toEqual([]);
    expect(await stored("AccessToken")).toEqual([]);
  });

  test("ends the grant when a code that was used comes back", async () => {
    const person = browser();
    const page = await asked(person, owner);
    const { code } = sentTo(await decided(person, page, "allow"));
    await exchange(code ?? "");

    const replayed = await exchange(code ?? "");

    expect(replayed).toMatchObject({
      status: 400,
      json: { error: "invalid_grant" },
    });
    expect(await grants()).toEqual([]);
  });

  test("go on once the person signed out and the server forgot their browser", async () => {
    const tokens = await connected(owner);
    await closeSessions();
    await pool.query("TRUNCATE authorization_sessions");

    expect(await refresh(tokens.refresh_token)).toMatchObject({
      status: 200,
    });
  });

  test("are given for no other resource than /mcp", async () => {
    const tokens = await connected(owner);

    const other = await token({
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
      resource: `${APP}/api`,
    });

    expect(other).toMatchObject({
      status: 400,
      json: { error: "invalid_target" },
    });
  });

  test("are refused in JSON, whatever a client says it reads", async () => {
    const answer = await send(
      "POST",
      TOKEN,
      {
        accept: "text/html",
        "content-type": "application/x-www-form-urlencoded",
      },
      new URLSearchParams({
        client_id: CLIENT,
        grant_type: "refresh_token",
        refresh_token: "unknown",
      }).toString(),
    );

    expect(answer.status).toBe(400);
    expect(answer.headers["content-type"]).toBe(
      "application/json; charset=utf-8",
    );
    expect(JSON.parse(answer.body)).toMatchObject({ error: "invalid_grant" });
  });

  test("are given to no page of another origin", async () => {
    const said = vi.spyOn(console, "info").mockImplementation(() => {});
    const { refresh_token } = await connected(owner);

    const answer = await send(
      "POST",
      TOKEN,
      {
        origin: "http://127.0.0.1",
        "content-type": "application/x-www-form-urlencoded",
      },
      new URLSearchParams({
        client_id: CLIENT,
        grant_type: "refresh_token",
        refresh_token,
      }).toString(),
    );

    expect(answer.status).toBe(400);
    expect(answer.headers).not.toHaveProperty("access-control-allow-origin");
    expect(await refresh(refresh_token)).toMatchObject({ status: 200 });
    expect(said).not.toHaveBeenCalled();
    said.mockRestore();
  });

  test("are not given to a client that asks to act for itself", async () => {
    const answer = await token({ grant_type: "client_credentials" });

    expect(answer).toMatchObject({
      status: 400,
      json: { error: "unsupported_grant_type" },
    });
  });
});

describe("what goes wrong in the authorization server", () => {
  // A second line that reads as one of the calls that led there.
  const MESSAGE = "owner@example.com\n    at owner@example.com";
  const secret = () => Promise.reject(new RangeError(MESSAGE));
  const failing = (broken: string) =>
    serverWith({
      storage: (kind) =>
        kind === broken ? { upsert: secret, find: secret } : {},
    });

  test.each([
    ["when it answers a browser", "Interaction", {}, 303],
    ["before it does", "Session", { cookie: `${REMEMBERED}=s1` }, 500],
  ])(
    "is reported by its name and where it was %s, and answered with no detail",
    async (_, broken, headers, status) => {
      const said = vi.spyOn(console, "error").mockImplementation(() => {});
      const { send, reported } = await failing(broken);

      const sent = await send("GET", asking(), headers);

      expect(sent.status).toBe(status);
      expect(sent.location).toBe(status === 303 ? "/agents/requests" : "");
      expect(sent.body).not.toContain("owner");
      expect(reported).toHaveLength(1);
      const [failure] = reported;
      expect(failure).toBeInstanceOf(AuthorizationServerFailure);
      expect(failure).toMatchObject({ message: "RangeError" });
      expect(inspect(failure)).not.toContain("owner");
      expect(inspect(failure)).toMatch(
        /^AuthorizationServerFailure: RangeError\n {4}at .*agents\.database\.test\.ts/,
      );
      expect(said).not.toHaveBeenCalled();
      said.mockRestore();
    },
  );

  test("is reported with none of the lines of its message when that was changed since", async () => {
    const { send, reported } = await serverWith({
      storage: () => ({
        find() {
          const thrown = new RangeError(MESSAGE);
          // Written when it is first read, and kept.
          expect(thrown.stack).toContain(MESSAGE);
          thrown.message = "changed";
          return Promise.reject(thrown);
        },
      }),
    });

    await send("GET", asking(), { cookie: `${REMEMBERED}=s1` });

    expect(reported).toHaveLength(1);
    // The brackets are those of an error with no line of a call.
    expect(inspect(reported[0])).toBe(
      "[AuthorizationServerFailure: RangeError]",
    );
    expect(inspect(reported[0])).not.toContain("owner");
  });

  test.each([
    ["for the request", "Interaction"],
    ["for the client", "Client"],
  ])(
    "is reported when a page asks the server %s, and answered with an error",
    async (_, broken) => {
      const { send, reported } = await failing(broken);
      const person = browser();
      const page = await asked(person, owner);

      const sent = await send("GET", formOf(page), {
        cookie: person.cookiesFor(formOf(page)),
      });

      expect(sent.status).toBe(500);
      expect(reported).toEqual([new RangeError(MESSAGE)]);
    },
  );
});

describe("the routes that the telemetry is told", () => {
  test("are named as the router spells them, with no value of a request", async () => {
    const person = browser();

    await connected(owner, person);

    expect(new Set(routed)).toEqual(
      new Set([
        "/oauth/authorize",
        "/oauth/authorize/:uid",
        "/oauth/token",
        "/agents/requests/:uid",
        "/sign-in",
        "/sign-in/callback",
      ]),
    );
  });
});

describe("the applications that a person allowed", () => {
  // What their page tells of each, in its order: its name, and where it is
  // described.
  async function shown(person: ReturnType<typeof browser>) {
    const { body } = await person.go("/agents");
    const each =
      /<bdi>([^<]*)<\/bdi>.*?<dt>It is described at<\/dt><dd>([^<]*)</g;
    return [...body.matchAll(each)].map(([, name, host]) => [name, host]);
  }

  const revoked = (person: ReturnType<typeof browser>, client = CLIENT) =>
    person.go("/agents/revocation", { client });

  test("are shown to them, and can do nothing more once revoked, whatever they hold and however many times they were allowed", async () => {
    const person = browser();
    const first = await connected(owner, person);
    const second = await connected(owner, person);
    const page = await asked(person, owner);
    const { code } = sentTo(await decided(person, page, "allow"));
    const access = kept("AccessToken");

    const before = await shown(person);
    const usable = await access.find(first.access_token);
    const answer = await revoked(person);

    expect(before).toEqual([["Example Agent", "agent.example"]]);
    expect(usable).toMatchObject({ accountId: owner, clientId: CLIENT });
    expect(answer).toMatchObject({ status: 303, location: "/agents" });
    expect(await shown(person)).toEqual([]);
    for (const tokens of [first, second]) {
      expect(await access.find(tokens.access_token)).toBeUndefined();
      expect(await refresh(tokens.refresh_token)).toMatchObject({
        status: 400,
        json: { error: "invalid_grant" },
      });
    }
    expect(await exchange(code ?? "")).toMatchObject({
      status: 400,
      json: { error: "invalid_grant" },
    });
    expect(await grants()).toEqual([]);
  });

  test("can be connected again once revoked", async () => {
    const person = browser();
    await connected(owner, person);
    await revoked(person);

    const again = await connected(owner, person);

    expect(await refresh(again.refresh_token)).toMatchObject({ status: 200 });
    expect(await shown(person)).toHaveLength(1);
  });

  test("go on for others who allowed the same, and so do the others they allowed", async () => {
    const other = clientWith({
      client_name: "Another Agent",
      application_type: "native",
      redirect_uris: [REDIRECT],
      grant_types: ["authorization_code", "refresh_token"],
    });
    const person = browser();
    const guest = browser();
    await connected(owner, person);
    const theirs = await connected("guest@example.com", guest);
    const page = await asked(person, owner, { client_id: other });
    const { code } = sentTo(await decided(person, page, "allow"));

    await revoked(person);
    const goesOn = await token({
      client_id: other,
      grant_type: "authorization_code",
      code: code ?? "",
      code_verifier: VERIFIER,
      redirect_uri: REDIRECT,
    });

    expect(goesOn.status).toBe(200);
    expect(await shown(person)).toEqual([["Another Agent", "agent.example"]]);
    expect(await refresh(theirs.refresh_token)).toMatchObject({ status: 200 });
    expect(await shown(guest)).toEqual([["Example Agent", "agent.example"]]);
  });

  test("keep the name they had when they were allowed, whatever they call themselves since", async () => {
    const person = browser();
    await connected(owner, person);

    documents.set(CLIENT, { client_id: CLIENT, client_name: "Your bank" });

    expect(await shown(person)).toEqual([["Example Agent", "agent.example"]]);
  });

  test("are never one whose address is too long to name it by", async () => {
    const person = browser();
    const start = "https://agent.example/";
    const id = start + "a".repeat(2049 - start.length);
    documents.set(id, { client_id: id, redirect_uris: [REDIRECT] });

    const page = await asked(person, owner, { client_id: id });

    expect(page.status).toBe(400);
    expect(formOf(page)).toBe("");
  });
});
