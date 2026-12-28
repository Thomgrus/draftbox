import { describe, expect, test } from "vitest";
import { publishingEndpoints } from "../../../src/adapters/http/publishing.ts";
import { randomPublishingTickets } from "../../../src/adapters/system/session-tokens.ts";
import { prepareVersion } from "../../../src/application/prepare-version.ts";
import { publishVersion } from "../../../src/application/publish-version.ts";
import {
  issuePublishingTicket,
  resolvePublishingTicket,
} from "../../../src/application/publishing-ticket.ts";
import { spendAllowance } from "../../../src/application/spend-allowance.ts";
import { foundSpaceAccess } from "../../../src/domain/access.ts";
import { allowed, parseClientId } from "../../../src/domain/agent.ts";
import { LIMITS } from "../../../src/domain/limits.ts";
import { inMemoryStore } from "../../application/in-memory-store.ts";
import { hero, landing, owner } from "../../contracts/store.ts";
import { signIn } from "../../signed-in.ts";
import { unwrap } from "../../unwrap.ts";
import { APPLICATION_HEADERS } from "./expected-headers.ts";

const ORIGIN = "https://draftbox.example";
const VERSIONS = "/publishing/versions";
const SCRIPT = "/publishing/draftbox-publish.mjs";
const START = new Date("2026-03-01T12:00:00Z");
const client = unwrap(parseClientId("https://agent.example/client.json"));
const page = { path: "index.html", hash: "a".repeat(64), size: 120 };

type Deps = Parameters<typeof publishingEndpoints>[0];

// The owner has a prototype, hero, and allowed an agent that has a ticket
// for it.
async function setup(overrides: Partial<Deps> = {}) {
  const clock = { now: () => START };
  const store = inMemoryStore(
    {
      spaces: [{ space: landing, access: foundSpaceAccess(owner) }],
      prototypes: [hero],
    },
    clock.now,
  );
  const scopes = new Set(["publish"] as const);
  const grant = await store.allow({
    person: owner,
    client,
    name: undefined,
    scopes,
    allowedAt: START,
    lasts: 3600,
    holds: [],
  });
  const deps = { ...store, clock, ticketSecrets: randomPublishingTickets };
  const { ticket } = unwrap(
    await issuePublishingTicket(deps).execute({
      actor: unwrap(
        allowed({ person: owner, client, grant, scopes }, "publish"),
      ),
      prototypeId: hero.id,
    }),
  );
  const reported: unknown[] = [];
  const routed: string[] = [];
  const answers = publishingEndpoints({
    prepareVersion: prepareVersion(deps),
    publishVersion: publishVersion(deps),
    resolvePublishingTicket: resolvePublishingTicket(deps),
    spendAllowance: spendAllowance(deps),
    assets: new Map([["draftbox-publish.mjs", new TextEncoder().encode("1")]]),
    report: (error) => reported.push(error),
    routed: (route) => routed.push(route),
    ...overrides,
  });
  async function call(
    path: string,
    { headers, body = { files: [page] }, method = "POST" }: Asked = {},
  ) {
    const answer = await answers(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: { authorization: `Bearer ${ticket}`, ...headers },
        ...(method === "POST" && { body: JSON.stringify(body) }),
      }),
    );
    const text = await answer.text();
    return {
      status: answer.status,
      headers: Object.fromEntries(answer.headers),
      body: text === "" ? undefined : JSON.parse(text),
    };
  }
  return { call, ticket, store, clock, reported, routed };
}
type Asked = {
  readonly headers?: Record<string, string>;
  readonly body?: unknown;
  readonly method?: string;
};

const refusal = (status: number, code: string) => ({
  status,
  headers: expect.objectContaining({
    ...APPLICATION_HEADERS,
    "cache-control": "no-store",
    "content-type": "application/problem+json",
  }),
  body: { status, code },
});

describe("a call with a ticket", () => {
  test("prepares then publishes a version of the prototype of the ticket, as its agent", async () => {
    const { call, store, routed } = await setup();

    const prepared = await call(`${VERSIONS}/prepare`);
    store.upload(hero.id, page);
    const published = await call(VERSIONS);

    expect(prepared).toMatchObject({
      status: 200,
      headers: { ...APPLICATION_HEADERS, "cache-control": "no-store" },
      body: {
        missing: [
          {
            hash: page.hash,
            size: page.size,
            upload: { method: "PUT", url: expect.stringContaining(hero.id) },
          },
        ],
      },
    });
    expect(published).toMatchObject({
      status: 200,
      body: { prototype: hero.id, number: 1, files: [page] },
    });
    expect(await store.versions.latest(hero.id)).toMatchObject({ client });
    expect(routed).toEqual([`${VERSIONS}/prepare`, VERSIONS]);
  });

  test("is told what the manifest is refused for, as one with a session is", async () => {
    const { call } = await setup();

    expect(await call(`${VERSIONS}/prepare`, { body: { files: [] } })).toEqual(
      refusal(422, "missing-entry-page"),
    );
    expect(await call(VERSIONS)).toEqual(refusal(409, "files-missing"));
    expect(await call(VERSIONS, { body: { files: 1 } })).toEqual(
      refusal(400, "invalid-request"),
    );
  });

  test("is refused when it is longer than any manifest", async () => {
    const { call } = await setup();
    const body = { files: "a".repeat(LIMITS.filesPerVersion * 2000) };

    expect(await call(VERSIONS, { body })).toEqual(
      refusal(413, "request-too-large"),
    );
  });

  test("is refused from any page, one of the application included", async () => {
    const { call, store } = await setup();
    store.upload(hero.id, page);

    for (const origin of [ORIGIN, "https://elsewhere.example", "null"]) {
      for (const path of [VERSIONS, `${VERSIONS}/prepare`]) {
        const answer = await call(path, { headers: { origin } });
        expect(answer).toEqual(refusal(403, "cross-origin"));
        expect(answer.headers).not.toHaveProperty(
          "access-control-allow-origin",
        );
      }
    }
    expect(await store.versions.latest(hero.id)).toBeUndefined();
  });

  test("is refused before it is read once the agent spent its allowance, with how long to wait", async () => {
    const { call, store } = await setup();
    store.upload(hero.id, page);
    await store.agentAllowances.spend(
      { person: owner, client },
      LIMITS.agentAllowance - LIMITS.agentCallCost.publish,
      LIMITS.agentAllowanceTime,
    );
    expect(await call(`${VERSIONS}/prepare`)).toMatchObject({ status: 200 });

    for (const path of [VERSIONS, `${VERSIONS}/prepare`]) {
      const answer = await call(path, { body: 1 });
      expect(answer).toEqual(refusal(429, "too-many-calls"));
      expect(answer.headers).toMatchObject({ "retry-after": "60" });
    }
    expect(await store.versions.latest(hero.id)).toBeUndefined();
  });

  test("is refused when what the agent spent cannot be counted, and that is reported", async () => {
    const lost = new Error("lost");
    const { call, store, reported } = await setup({
      spendAllowance: { execute: () => Promise.reject(lost) },
    });
    store.upload(hero.id, page);

    expect(await call(VERSIONS)).toEqual(refusal(500, "internal-error"));
    expect(await store.versions.latest(hero.id)).toBeUndefined();
    expect(reported).toEqual([lost]);
  });

  test("that fails is reported, and told nothing of why", async () => {
    const lost = new Error("lost");
    const { call, reported } = await setup({
      publishVersion: { execute: () => Promise.reject(lost) },
    });

    expect(await call(VERSIONS)).toEqual(refusal(500, "internal-error"));
    expect(reported).toEqual([lost]);
  });
});

describe("a call with no ticket that stands", () => {
  test.each([
    ["none", ""],
    ["one that was never given", `Bearer ${"a".repeat(43)}`],
    ["what is no ticket", "Bearer ticket"],
    ["a scheme alone", "Bearer"],
    ["another scheme", "Basic b3duZXI6"],
  ])("is refused with %s", async (_, authorization) => {
    const { call, store, reported } = await setup();
    store.upload(hero.id, page);

    for (const path of [VERSIONS, `${VERSIONS}/prepare`]) {
      expect(await call(path, { headers: { authorization } })).toEqual(
        refusal(401, "unauthenticated"),
      );
    }
    expect(await store.versions.latest(hero.id)).toBeUndefined();
    expect(reported).toEqual([]);
  });

  test("is refused with the session of the owner, in its cookie or as a ticket", async () => {
    const { call, store, clock } = await setup();
    const cookie = await signIn(store, clock).cookie(owner);
    const session = cookie.replace("__Host-session=", "");

    for (const headers of [
      { cookie, authorization: "" },
      { authorization: `Bearer ${session}` },
    ]) {
      expect(await call(VERSIONS, { headers })).toEqual(
        refusal(401, "unauthenticated"),
      );
    }
  });

  test("is refused with a ticket in the address or in a cookie", async () => {
    const { call, ticket } = await setup();

    expect(
      await call(`${VERSIONS}?access_token=${ticket}&ticket=${ticket}`, {
        headers: { authorization: "", cookie: `ticket=${ticket}` },
      }),
    ).toEqual(refusal(401, "unauthenticated"));
  });
});

describe("the script that publishes", () => {
  test("is given to anyone, never without asking whether it changed", async () => {
    const { call, routed } = await setup();

    expect(
      await call(SCRIPT, { method: "GET", headers: { authorization: "" } }),
    ).toEqual({
      status: 200,
      headers: expect.objectContaining({
        ...APPLICATION_HEADERS,
        "content-type": "text/javascript; charset=utf-8",
        "cache-control": "no-cache",
      }),
      body: 1,
    });
    expect(routed).toEqual([SCRIPT]);
  });

  test("is not found where it was not built, and nothing else is there", async () => {
    const { call } = await setup({ assets: new Map() });

    for (const path of [SCRIPT, "/publishing/", "/publishing/other"]) {
      expect(await call(path, { method: "GET" })).toEqual(
        refusal(404, "not-found"),
      );
    }
  });
});
