import { hash } from "node:crypto";
import { request } from "node:http";
import { Pool } from "pg";
import { afterAll, afterEach, beforeEach, expect, inject, vi } from "vitest";
import {
  AUTHORIZATION,
  TOKEN,
} from "../../src/adapters/http/authorization-addresses.ts";
import { listen } from "../../src/adapters/node/server.ts";
import {
  postgresAuthorizationAdapter,
  WITHOUT_UNSTORED_KINDS,
} from "../../src/adapters/postgres/authorization-adapter.ts";
import { postgresDatabase } from "../../src/adapters/postgres/database.ts";
import { postgresStore } from "../../src/adapters/postgres/store.ts";
import type {
  PrototypeFileStore,
  SecurityJournal,
} from "../../src/application/ports/driven.ts";
import type { SecurityEvent } from "../../src/application/ports/security-event.ts";
import { agentAuthorization } from "../../src/composition/agents.ts";
import { parseConfig } from "../../src/composition/config.ts";
import { draftbox } from "../../src/composition/draftbox.ts";
import { inMemoryIdentityProvider } from "../application/in-memory-identity-provider.ts";
import { inMemoryStore } from "../application/in-memory-store.ts";
import { freePort } from "../run-resources.ts";
import { unwrap } from "../unwrap.ts";

// The whole application on a server of Node, as an installation runs it
// behind what encrypts for it, with the authorization server on Postgres,
// a browser and a client of OAuth: what the tests of what agents get drive.
// A file that imports this has a new application, on a database with no
// grant, before each of its tests.

export const APP = "https://draftbox.example";
export const MCP = `${APP}/mcp`;
export const CLIENT = "https://agent.example/oauth/client.json";
export const REDIRECT = "http://127.0.0.1:7777/callback";
export const owner = "owner@example.com";
// What the server keeps in a browser: what it knows it by, a request that
// waits for an answer, and one to come back to.
export const REMEMBERED = "__Host-authorization-session";
export const QUESTION = "__Secure-authorization-question";
export const RESUMED = "__Secure-authorization-resumed";
export const VERIFIER = "v".repeat(43);
const CHALLENGE = hash("sha256", VERIFIER, "base64url");

export const pool = new Pool({ connectionString: inject("databaseUrl") });
const database = postgresDatabase(pool);
export const store = postgresStore(database);
const identity = inMemoryIdentityProvider();
export const kept = postgresAuthorizationAdapter(database);
// The documents that clients publish, each at the address that is its id.
export const documents = new Map<string, unknown>();

const configAt = (origin: string, publicLinks: "on" | "off") =>
  unwrap(
    parseConfig({
      DRAFTBOX_ORIGIN: origin,
      DRAFTBOX_PROTOTYPES_DOMAIN: "prototypes.example",
      DRAFTBOX_CREATORS: owner,
      DRAFTBOX_PUBLIC_LINKS: publicLinks,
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
export type Answer = {
  readonly status: number;
  readonly headers: Record<string, string | string[] | undefined>;
  readonly location: string;
  readonly body: string;
  readonly bytes: Uint8Array;
};

// The origins that the application reaches for good, such as that of a
// storage.
export const reached = new Set<string>();

// Stands for the network between the server and the clients: the library
// reaches no address of this machine.
const reach = fetch;
vi.stubGlobal("fetch", async (...asked: Parameters<typeof fetch>) => {
  const [input] = asked;
  const address = String(input instanceof Request ? input.url : input);
  if (reached.has(new URL(address).origin)) return reach(...asked);
  const document = documents.get(address);
  return document === undefined
    ? new Response(null, { status: 404 })
    : Response.json(document);
});

type Server = Awaited<ReturnType<typeof agentAuthorization>>;

// Tokens that stand on every application of a test beside those that its
// authorization server gave, and what each is for: a test that is not about
// getting one spares itself the way there, and spares it the mutants of all
// that is on that way.
export const standing = new Map<string, Awaited<ReturnType<Server["given"]>>>();

const stops: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

// The application as it listens, with what it reported and the routes it
// told of, and what a client that speaks in the clear to it gets, having
// named the host of the application, unless told another, as what encrypts
// in front of it would.
export async function serverWith(overrides: {
  // Where the application answers, APP unless told.
  readonly origin?: string;
  // Whether a prototype may be public, which it may unless told.
  readonly publicLinks?: "on" | "off";
  // What the authorization server keeps things of a kind with.
  readonly storage?: (kind: string) => Partial<ReturnType<typeof kept>>;
  // What the application stores the rest with.
  readonly store?: Partial<typeof store>;
  // Where it keeps files, in memory unless told.
  readonly files?: PrototypeFileStore;
  // The files it serves, none unless told.
  readonly assets?: ReadonlyMap<string, Uint8Array<ArrayBuffer>>;
}) {
  const { origin = APP, files = inMemoryStore().files } = overrides;
  const { publicLinks = "on" } = overrides;
  const reported: unknown[] = [];
  const events: SecurityEvent[] = [];
  const journal: SecurityJournal = {
    record: (event) => void events.push(event),
  };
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
    { report: (error) => reported.push(error), journal },
  );
  const app = draftbox(configAt(origin, publicLinks), {
    ...store,
    ...overrides.store,
    files,
    identity: identity.provider,
    authorizationServer: {
      ...server,
      given: async (token) => standing.get(token) ?? server.given(token),
    },
    assets: overrides.assets ?? new Map(),
    report: (error) => reported.push(error),
    journal,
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
          headers: { host: new URL(origin).host, ...headers },
        },
        (answer) => {
          const chunks: Uint8Array[] = [];
          answer.on("data", (chunk) => chunks.push(chunk));
          answer.on("end", () => {
            const bytes = Buffer.concat(chunks);
            resolve({
              status: answer.statusCode ?? 0,
              headers: answer.headers,
              location: answer.headers.location ?? "",
              body: bytes.toString(),
              bytes,
            });
          });
          answer.on("error", reject);
        },
      );
      sent.on("error", reject);
      sent.end(body);
    });
  }
  return { send, reported, routed, events };
}

export let send: Awaited<ReturnType<typeof serverWith>>["send"];
export let reported: unknown[];
export let routed: string[];
// What the journal of security events was told, the first first.
export let events: readonly SecurityEvent[];

afterAll(() => pool.end());

beforeEach(async () => {
  ({ send, reported, routed, events } = await serverWith({}));
  documents.clear();
  standing.clear();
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
       authorization_sessions, sessions, agent_allowances CASCADE`,
  );
});

// A browser: it keeps the cookies it is told to, each for the paths it is
// for, and shows them where they belong. Its requests reach the
// application of this run, until something routes them to another
// instance of it.
export function browser(app = APP) {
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

// What the owner is served at the addresses of a site, having gone there
// with a browser that knew neither the application nor the site.
export async function visitor(
  { send }: Pick<Awaited<ReturnType<typeof serverWith>>, "send">,
  siteUrl: string,
) {
  const { host, origin } = new URL(siteUrl);
  // What the browser keeps there: the cookie of each name.
  const cookies = new Map<string, string>();
  // Asks for an address there, as someone who goes to it unless told that
  // a page loads it.
  async function go(address: string, loaded = false) {
    const answer = await send("GET", address.replace(origin, ""), {
      host,
      cookie: [...cookies.values()].join("; "),
      ...(!loaded && {
        "sec-fetch-mode": "navigate",
        "sec-fetch-dest": "document",
      }),
    });
    for (const set of [answer.headers["set-cookie"] ?? []].flat()) {
      const pair = set.split(";", 1).join("");
      const name = pair.slice(0, pair.indexOf("="));
      if (pair === `${name}=`) cookies.delete(name);
      else cookies.set(name, pair);
    }
    return answer;
  }
  const left = await go(siteUrl);
  const someone = browser();
  const sent = await someone.follow(left.location);
  const back = await someone.signIn(sent.location, owner);
  await go(back.location);
  return async (path: string) => {
    const { status, headers, body, bytes } = await go(
      `${origin}/${path}`,
      true,
    );
    return { status, type: headers["content-type"], body, bytes };
  };
}

export const asking = (overrides: Record<string, string> = {}) =>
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

export async function token(form: Record<string, string>) {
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
export async function askedAt(
  address: string,
  person: ReturnType<typeof browser>,
  as: string,
) {
  const sent = await person.follow(address);
  if (!sent.location.startsWith("memory:")) return sent;
  const back = await person.signIn(sent.location, as);
  return person.follow(back.location);
}

export const asked = (
  person: ReturnType<typeof browser>,
  as: string,
  overrides?: Record<string, string>,
) => askedAt(asking(overrides), person, as);

// What the page that asks sends its form to.
export const formOf = (page: Answer) =>
  /<form class="choice" method="post" action="([^"]+)"/.exec(page.body)?.[1] ??
  "";

// Where the page that answers a form sends the browser on to by itself.
export const nextOf = (page: Answer) =>
  /<meta http-equiv="refresh" content="0; url=([^"]+)"/.exec(page.body)?.[1] ??
  "";

// Where the page that waits for a click sends the browser on to.
export const linkOf = (page: Answer) =>
  /<a class="button main" href="([^"]+)">/.exec(page.body)?.[1] ?? "";

// Answers the page that asks, and goes on to where the client is sent.
export async function decided(
  person: ReturnType<typeof browser>,
  page: Answer,
  decision: "allow" | "refuse",
) {
  const answered = await person.go(formOf(page), { decision });
  return person.follow(nextOf(answered));
}

// What the client is sent, at the address it asked for.
export function sentTo(answer: Answer) {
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
export function clientWith(properties: Record<string, unknown>) {
  clients += 1;
  const id = `https://agent.example/clients/${clients}.json`;
  documents.set(id, { client_id: id, ...properties });
  return id;
}

export const exchange = (code: string) =>
  token({
    grant_type: "authorization_code",
    code,
    code_verifier: VERIFIER,
    redirect_uri: REDIRECT,
  });

export const refresh = (refresh_token: string) =>
  token({ grant_type: "refresh_token", refresh_token });

// Has someone connect the client, and gives the tokens it gets.
export async function connected(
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

export async function stored(kind: string) {
  const { rows } = await pool.query(
    `SELECT payload, expires_at FROM authorization_tokens
       WHERE kind = $1 ORDER BY expires_at`,
    [kind],
  );
  return rows;
}

export async function grants() {
  const { rows } = await pool.query(
    "SELECT id, payload, expires_at FROM authorization_grants",
  );
  return rows;
}

export const closeSessions = () => pool.query("TRUNCATE sessions CASCADE");
