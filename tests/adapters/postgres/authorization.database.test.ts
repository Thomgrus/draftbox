import { hash } from "node:crypto";
import { inspect } from "node:util";
import { sql } from "drizzle-orm";
import { errors } from "oidc-provider";
import { Pool } from "pg";
import {
  afterAll,
  beforeEach,
  describe,
  expect,
  inject,
  onTestFinished,
  test,
  vi,
} from "vitest";
import { z } from "zod";
import {
  NotStoredError,
  postgresAuthorizationAdapter,
} from "../../../src/adapters/postgres/authorization-adapter.ts";
import { postgresDatabase } from "../../../src/adapters/postgres/database.ts";
import { PostgresRefusal } from "../../../src/adapters/postgres/failure.ts";
import { postgresStore } from "../../../src/adapters/postgres/store.ts";
import { randomProposalNumbers } from "../../../src/adapters/system/session-tokens.ts";
import { confirmProposal } from "../../../src/application/access-proposal.ts";
import { grantAccess } from "../../../src/application/grant-access.ts";
import { sweep } from "../../../src/application/sweep.ts";
import {
  parseProposalId,
  parseProposalNumber,
} from "../../../src/domain/access-proposal.ts";
import { parseClientId, parseGrantId } from "../../../src/domain/agent.ts";
import { parseEmail, parseProposedEmail } from "../../../src/domain/email.ts";
import { parsePublishingTicketId } from "../../../src/domain/publishing-ticket.ts";
import { accessProposalRepositoryContract } from "../../contracts/access-proposal-repository.ts";
import { agentAllowanceRepositoryContract } from "../../contracts/agent-allowance-repository.ts";
import {
  type Allowed,
  agentGrantRepositoryContract,
} from "../../contracts/agent-grant-repository.ts";
import { publishingTicketRepositoryContract } from "../../contracts/publishing-ticket-repository.ts";
import { always, hero, landing, pricing } from "../../contracts/store.ts";
import { unwrap } from "../../unwrap.ts";

const pool = new Pool({ connectionString: inject("databaseUrl") });
// Holds locks from a connection of its own.
const elsewhere = new Pool({ connectionString: inject("databaseUrl") });

afterAll(async () => {
  await pool.end();
  await elsewhere.end();
});

const START = new Date("2026-03-01T12:00:00Z");
// What the storage reads on the clock of the database.
let instant = START;
const now = () => sql`${instant.toISOString()}::timestamptz`;
const after = (seconds: number) => {
  instant = new Date(START.getTime() + seconds * 1000);
};

const database = postgresDatabase(pool);
const storage = postgresAuthorizationAdapter(database, now);
const grants = storage("Grant");
const codes = storage("AuthorizationCode");
const accessTokens = storage("AccessToken");
const refreshTokens = storage("RefreshToken");
const sessions = storage("Session");
const interactions = storage("Interaction");

beforeEach(async () => {
  instant = START;
  await pool.query(
    `TRUNCATE spaces, space_viewers, prototypes, prototype_viewers,
       prototype_versions, version_files, prototype_previews, sessions,
       prototype_sessions, passes, deleted_prototypes, loose_contents,
       authorization_grants, authorization_tokens, authorization_sessions,
       publishing_tickets, access_proposals, agent_allowances`,
  );
});

const HOUR = 3600;
const sha256 = (id: string) => hash("sha256", id, "hex");

const grantOf = (id: string) => ({
  jti: id,
  kind: "Grant",
  accountId: "owner@example.com",
  clientId: "https://agent.example/client.json",
});
const under = (grantId: string, id: string, kind: string) => ({
  jti: id,
  kind,
  grantId,
  accountId: "owner@example.com",
  clientId: "https://agent.example/client.json",
});

// A grant with a code, an access token and a refresh token.
async function granted(grantId: string) {
  await grants.upsert(grantId, grantOf(grantId), HOUR);
  const ids = {
    code: `code-of-${grantId}`,
    access: `access-of-${grantId}`,
    refresh: `refresh-of-${grantId}`,
  };
  await codes.upsert(
    ids.code,
    under(grantId, ids.code, "AuthorizationCode"),
    HOUR,
  );
  await accessTokens.upsert(
    ids.access,
    under(grantId, ids.access, "AccessToken"),
    HOUR,
  );
  await refreshTokens.upsert(
    ids.refresh,
    under(grantId, ids.refresh, "RefreshToken"),
    HOUR,
  );
  return ids;
}

// Whether the storage still answers for the grant and each thing made
// from it.
async function leftOf(
  grantId: string,
  ids: Awaited<ReturnType<typeof granted>>,
) {
  return {
    grant: (await grants.find(grantId)) !== undefined,
    code: (await codes.find(ids.code)) !== undefined,
    access: (await accessTokens.find(ids.access)) !== undefined,
    refresh: (await refreshTokens.find(ids.refresh)) !== undefined,
  };
}
const ALL = { grant: true, code: true, access: true, refresh: true };
const NONE = { grant: false, code: false, access: false, refresh: false };

// How many rows each table has.
async function rows() {
  const { rows: counted } = await pool.query(
    `SELECT (SELECT count(*)::int FROM authorization_grants) AS grants,
            (SELECT count(*)::int FROM authorization_tokens) AS tokens,
            (SELECT count(*)::int FROM authorization_sessions) AS sessions`,
  );
  return counted[0];
}

// Everything the database has of what the server stored, as text.
async function everything(): Promise<string> {
  const { rows: all } = await pool.query(
    `SELECT (SELECT json_agg(g) FROM authorization_grants g)::text
         || (SELECT json_agg(t) FROM authorization_tokens t)::text
         || (SELECT json_agg(s) FROM authorization_sessions s)::text AS all`,
  );
  return all[0].all;
}

// Resolves once as many statements wait for a lock.
function waiting(count: number): Promise<void> {
  return vi.waitFor(
    async () => {
      const { rows: seen } = await elsewhere.query(
        `SELECT count(*)::int AS waiting FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      expect(seen).toEqual([{ waiting: count }]);
    },
    { timeout: 10_000 },
  );
}

// Starts each write while another connection holds what the statement
// locks, each once those before it wait, then lets go: they all began
// before any of them wrote.
async function crossing<Written>(
  lock: string,
  writes: readonly (() => Promise<Written>)[],
  between: () => Promise<void> = async () => {},
): Promise<PromiseSettledResult<Written>[]> {
  const holder = await elsewhere.connect();
  await holder.query("BEGIN");
  await holder.query(lock);
  const written: Promise<Written>[] = [];
  // Settled later, whatever happens here.
  const settled = () => Promise.allSettled(written);
  try {
    for (const write of writes) {
      written.push(write());
      void settled();
      await waiting(written.length);
    }
    await between();
  } finally {
    await holder.query("ROLLBACK");
    holder.release();
  }
  return settled();
}

describe("Postgres authorization adapter", () => {
  test("finds a code or a token by its id and its kind, with its id, and not by what it is stored under", async () => {
    await grants.upsert("g1", grantOf("g1"), HOUR);
    const payload = {
      ...under("g1", "secret-1", "RefreshToken"),
      scope: "use",
    };
    await refreshTokens.upsert("secret-1", payload, HOUR);

    expect(await refreshTokens.find("secret-1")).toEqual({
      ...payload,
      consumed: null,
    });
    expect(await refreshTokens.find(sha256("secret-1"))).toBeUndefined();
    expect(await refreshTokens.find("secret-2")).toBeUndefined();
    expect(await accessTokens.find("secret-1")).toBeUndefined();
    expect(await codes.find("secret-1")).toBeUndefined();
  });

  test("finds a grant by its id, with its id", async () => {
    const payload = { ...grantOf("g1"), resources: { mcp: "use" } };
    await grants.upsert("g1", payload, HOUR);

    expect(await grants.find("g1")).toEqual(payload);
    expect(await grants.find("g2")).toBeUndefined();
  });

  test("finds a session or a request by its id and its kind, with its id, and not by what it is stored under", async () => {
    const session = { jti: "cookie-1", kind: "Session", uid: "u1" };
    const request = { jti: "cookie-2", kind: "Interaction", returnTo: "/auth" };
    await sessions.upsert("cookie-1", session, HOUR);
    await interactions.upsert("cookie-2", request, HOUR);

    expect(await sessions.find("cookie-1")).toEqual(session);
    expect(await interactions.find("cookie-2")).toEqual(request);
    expect(await sessions.find("cookie-2")).toBeUndefined();
    expect(await interactions.find("cookie-1")).toBeUndefined();
    expect(await sessions.find(sha256("cookie-1"))).toBeUndefined();
  });

  test("keeps in the database none of the ids that open something, only their SHA-256", async () => {
    const ids = await granted("g1");
    await sessions.upsert("cookie-1", { jti: "cookie-1", uid: "u1" }, HOUR);
    // As the server stores a request: with the cookie of the session of
    // its browser.
    const session = { accountId: "owner@example.com", uid: "u1" };
    const request = { jti: "cookie-2", session };
    await interactions.upsert(
      "cookie-2",
      { ...request, session: { ...session, cookie: "cookie-1" } },
      HOUR,
    );

    const kept = await everything();

    expect(await interactions.find("cookie-2")).toEqual(request);

    const secrets = [...Object.values(ids), "cookie-1", "cookie-2"];
    for (const secret of secrets) {
      expect(kept).not.toContain(secret);
      expect(kept).toContain(sha256(secret));
    }
    // The text is what would show an id: it does show what is no secret.
    expect(kept).toContain("u1");
  });

  test("finds a session by its uid, among those of its kind, under an id that is not its own", async () => {
    const session = { jti: "cookie-1", kind: "Session", uid: "u1" };
    await sessions.upsert("cookie-1", session, HOUR);
    await interactions.upsert("cookie-2", { jti: "cookie-2", uid: "u2" }, HOUR);

    expect(await sessions.findByUid("u1")).toEqual({
      ...session,
      jti: expect.not.stringContaining("cookie-1"),
    });
    expect(await sessions.findByUid("u2")).toBeUndefined();
    expect(await sessions.findByUid("cookie-1")).toBeUndefined();
    expect(await interactions.findByUid("u2")).toMatchObject({ uid: "u2" });
    expect(await interactions.findByUid("u1")).toBeUndefined();
  });

  test("stores and destroys nothing under the id of a session found by its uid", async () => {
    const session = { jti: "cookie-1", kind: "Session", uid: "u1" };
    await sessions.upsert("cookie-1", session, HOUR);
    const found = await sessions.findByUid("u1");
    const id = z.string().parse(found?.jti);

    const asked = await Promise.allSettled([
      sessions.upsert(id, { ...found, accountId: "owner@example.com" }, HOUR),
      sessions.destroy(id),
    ]);

    for (const each of asked) {
      expect(each).toMatchObject({ reason: expect.any(NotStoredError) });
    }
    expect(await sessions.find(id)).toBeUndefined();
    expect(await sessions.find("cookie-1")).toEqual(session);
    expect(await rows()).toEqual({ grants: 0, tokens: 0, sessions: 1 });
  });

  test("replaces what it has of a session that is stored again, and its end", async () => {
    await sessions.upsert("cookie-1", { jti: "cookie-1", uid: "u1" }, HOUR);

    const later = {
      jti: "cookie-1",
      uid: "u1",
      accountId: "owner@example.com",
    };
    await sessions.upsert("cookie-1", later, 2 * HOUR);

    after(2 * HOUR - 1);
    expect(await sessions.find("cookie-1")).toEqual(later);
    expect(await rows()).toEqual({ grants: 0, tokens: 0, sessions: 1 });
  });

  test("replaces what it has of a token that is stored again, and its end", async () => {
    await grants.upsert("g1", grantOf("g1"), HOUR);
    await accessTokens.upsert("a1", under("g1", "a1", "AccessToken"), HOUR);

    const later = { ...under("g1", "a1", "AccessToken"), scope: "use" };
    await accessTokens.upsert("a1", later, 2 * HOUR);

    after(2 * HOUR - 1);
    expect(await accessTokens.find("a1")).toEqual({ ...later, consumed: null });
    expect(await rows()).toEqual({ grants: 1, tokens: 1, sessions: 0 });
  });

  test("keeps the codes and tokens of a grant that is stored again", async () => {
    const ids = await granted("g1");

    const wider = { ...grantOf("g1"), resources: { mcp: "use delete" } };
    await grants.upsert("g1", wider, 2 * HOUR);

    expect(await leftOf("g1", ids)).toEqual(ALL);
    after(2 * HOUR - 1);
    expect(await grants.find("g1")).toEqual(wider);
  });

  test("answers nothing of what is past its time on the clock of the database", async () => {
    const ids = await granted("g1");
    await grants.upsert("g1", grantOf("g1"), 2 * HOUR);
    await sessions.upsert("cookie-1", { jti: "cookie-1", uid: "u1" }, HOUR);

    after(HOUR - 1);
    expect(await leftOf("g1", ids)).toEqual(ALL);
    expect(await sessions.find("cookie-1")).toBeDefined();
    expect(await sessions.findByUid("u1")).toBeDefined();

    after(HOUR);
    expect(await leftOf("g1", ids)).toEqual({ ...NONE, grant: true });
    expect(await sessions.find("cookie-1")).toBeUndefined();
    expect(await sessions.findByUid("u1")).toBeUndefined();

    after(2 * HOUR - 1);
    expect(await grants.find("g1")).toBeDefined();
    after(2 * HOUR);
    expect(await grants.find("g1")).toBeUndefined();
  });

  test("stores nothing that has no end, and tells none of its values", async () => {
    await grants.upsert("g1", grantOf("g1"), HOUR);

    const refused = await Promise.allSettled([
      grants.upsert("grant-two", { ...grantOf("grant-two"), scope: "told" }),
      accessTokens.upsert("secret-1", under("g1", "secret-1", "AccessToken")),
      sessions.upsert("cookie-1", { jti: "cookie-1", uid: "uid-one" }),
    ]);

    for (const each of refused) {
      expect(each).toMatchObject({ reason: expect.any(PostgresRefusal) });
      // Everything the error holds, as a logger would write it.
      expect(inspect(each, { depth: Infinity, showHidden: true })).not.toMatch(
        /grant-two|told|secret-1|cookie-1|uid-one|owner@example\.com/,
      );
    }
    expect(await rows()).toEqual({ grants: 1, tokens: 0, sessions: 0 });
  });

  test("stores no code or token whose grant it does not have, and has the server refuse the request", async () => {
    const stored = codes.upsert(
      "c1",
      under("g1", "c1", "AuthorizationCode"),
      HOUR,
    );

    await expect(stored).rejects.toBeInstanceOf(errors.InvalidGrant);
    expect(await rows()).toEqual({ grants: 0, tokens: 0, sessions: 0 });
  });

  test("uses a refresh token up, and still finds it, used, while its grant lives", async () => {
    const ids = await granted("g1");
    after(60);

    await refreshTokens.consume(ids.refresh);

    after(HOUR - 1);
    expect(await refreshTokens.find(ids.refresh)).toEqual({
      ...under("g1", ids.refresh, "RefreshToken"),
      consumed: START.getTime() / 1000 + 60,
    });
    expect(await leftOf("g1", ids)).toEqual(ALL);
    expect(await codes.find(ids.code)).toMatchObject({ consumed: null });
  });

  test("uses up the kind it is asked, whatever another kind has under the same id", async () => {
    await grants.upsert("g1", grantOf("g1"), HOUR);
    await codes.upsert("same", under("g1", "same", "AuthorizationCode"), HOUR);
    await refreshTokens.upsert(
      "same",
      under("g1", "same", "RefreshToken"),
      HOUR,
    );

    await codes.consume("same");

    expect(await codes.find("same")).toMatchObject({
      consumed: START.getTime() / 1000,
    });
    expect(await refreshTokens.find("same")).toMatchObject({ consumed: null });
  });

  test("fails to use up what is already used, and ends its grant and no other", async () => {
    const ids = await granted("g1");
    const others = await granted("g2");
    await codes.consume(ids.code);

    const again = codes.consume(ids.code);

    await expect(again).rejects.toBeInstanceOf(errors.InvalidGrant);
    expect(await leftOf("g1", ids)).toEqual(NONE);
    expect(await leftOf("g2", others)).toEqual(ALL);
  });

  test("fails to use up what it does not have", async () => {
    const ids = await granted("g1");

    const used = refreshTokens.consume("refresh-of-nothing");

    await expect(used).rejects.toBeInstanceOf(errors.InvalidGrant);
    expect(await leftOf("g1", ids)).toEqual(ALL);
  });

  test("lets one of two requests that use the same code up at once do so, and ends the grant", async () => {
    const ids = await granted("g1");
    const others = await granted("g2");
    // Each request on a connection of its own.
    const second = new Pool({
      connectionString: inject("databaseUrl"),
      max: 1,
    });
    const other = postgresAuthorizationAdapter(postgresDatabase(second), now);

    const used = await crossing("SELECT FROM authorization_tokens FOR UPDATE", [
      () => codes.consume(ids.code),
      () => other("AuthorizationCode").consume(ids.code),
    ]).finally(() => second.end());

    expect(used.map((each) => each.status).sort()).toEqual([
      "fulfilled",
      "rejected",
    ]);
    expect(used).toContainEqual({
      status: "rejected",
      reason: expect.any(errors.InvalidGrant),
    });
    expect(await leftOf("g1", ids)).toEqual(NONE);
    expect(await leftOf("g2", others)).toEqual(ALL);
  });

  test("removes a token alone when it is destroyed", async () => {
    const ids = await granted("g1");
    await refreshTokens.upsert(
      ids.access,
      under("g1", ids.access, "RefreshToken"),
      HOUR,
    );

    await accessTokens.destroy(ids.access);

    expect(await leftOf("g1", ids)).toEqual({ ...ALL, access: false });
    expect(await refreshTokens.find(ids.access)).toBeDefined();
  });

  test("removes a session alone when it is destroyed", async () => {
    await sessions.upsert("cookie-1", { jti: "cookie-1", uid: "u1" }, HOUR);
    await sessions.upsert("cookie-2", { jti: "cookie-2", uid: "u2" }, HOUR);
    await interactions.upsert("cookie-1", { jti: "cookie-1" }, HOUR);

    await sessions.destroy("cookie-1");

    expect(await sessions.find("cookie-1")).toBeUndefined();
    expect(await sessions.find("cookie-2")).toBeDefined();
    expect(await interactions.find("cookie-1")).toBeDefined();
  });

  test.for([
    ["the grant is destroyed", () => grants.destroy("g1")],
    ["its access tokens are revoked", () => accessTokens.revokeByGrantId("g1")],
    [
      "its refresh tokens are revoked",
      () => refreshTokens.revokeByGrantId("g1"),
    ],
    ["its codes are revoked", () => codes.revokeByGrantId("g1")],
  ] as const)(
    "removes a grant with everything made from it, and nothing else, when %s",
    async ([, revoke]) => {
      const ids = await granted("g1");
      const others = await granted("g2");
      await sessions.upsert("cookie-1", { jti: "cookie-1", uid: "u1" }, HOUR);

      await revoke();

      expect(await leftOf("g1", ids)).toEqual(NONE);
      expect(await leftOf("g2", others)).toEqual(ALL);
      expect(await rows()).toEqual({ grants: 1, tokens: 3, sessions: 1 });
    },
  );

  test("has no client, and fails for what nothing here asks of it", async () => {
    expect(
      await storage("Client").find("https://agent.example"),
    ).toBeUndefined();
    const asked = await Promise.allSettled([
      storage("Client").upsert("c", {}, HOUR),
      storage("DeviceCode").find("d"),
      grants.consume("g1"),
      grants.findByUid("u1"),
      grants.revokeByGrantId("g1"),
      codes.findByUserCode("user-code"),
      codes.findByUid("u1"),
      sessions.consume("cookie-1"),
      sessions.revokeByGrantId("g1"),
    ]);
    for (const each of asked) {
      expect(each).toMatchObject({ reason: expect.any(NotStoredError) });
    }
  });
});

describe("Postgres repositories of what agents were given", () => {
  const store = postgresStore(database, now);
  const { agentGrants } = store;
  const owner = unwrap(parseEmail("owner@example.com"));
  const client = unwrap(parseClientId("https://agent.example/client.json"));

  let approvals = 0;
  const open = async () => ({
    store,
    repository: agentGrants,
    // As the authorization server stores it.
    async allow(allowed: Allowed) {
      const { person, name, scopes, allowedAt, lasts, holds } = allowed;
      approvals += 1;
      const id = `approval-${approvals}`;
      const payload = {
        ...grantOf(id),
        accountId: person,
        clientId: allowed.client,
        iat: allowedAt.getTime() / 1000,
        resources: { mcp: [...scopes].join(" ") },
        ...(name !== undefined && { clientName: name }),
      };
      await grants.upsert(id, payload, lasts);
      for (const [n, held] of holds.entries()) {
        const tokens = storage(held.kind);
        await tokens.upsert(`${id}-${n}`, under(id, "", held.kind), held.lasts);
        if (held.used) await tokens.consume(`${id}-${n}`);
      }
      return unwrap(parseGrantId(id));
    },
    after,
    start: START,
  });
  agentGrantRepositoryContract(open);
  publishingTicketRepositoryContract(open);
  accessProposalRepositoryContract(open);
  agentAllowanceRepositoryContract(open);

  test("removes what was made from the grants it ends, those that can do nothing too", async () => {
    const ids = await granted("g1");
    await grants.upsert("g2", grantOf("g2"), HOUR);
    const others = { ...grantOf("g3"), accountId: "guest@example.com" };
    await grants.upsert("g3", others, HOUR);

    await agentGrants.revoke(owner, client);

    expect(await leftOf("g1", ids)).toEqual(NONE);
    expect(await rows()).toEqual({ grants: 1, tokens: 0, sessions: 0 });
  });

  test("ends beside a sweep of the same grants, neither waiting for the other for ever", async () => {
    // Stored against the order of their ids.
    await granted("g2");
    await granted("g1");
    after(HOUR);

    const ended = await crossing<unknown>(
      "SELECT FROM authorization_grants WHERE id = 'g1' FOR UPDATE",
      [
        () => postgresStore(database, now).authorization.deleteExpired(),
        () => agentGrants.revoke(owner, client),
      ],
    );

    expect(ended.map(({ status }) => status)).toEqual([
      "fulfilled",
      "fulfilled",
    ]);
    expect(await rows()).toEqual({ grants: 0, tokens: 0, sessions: 0 });
  });
});

describe("Postgres publishing tickets that several things end at once", () => {
  const store = postgresStore(database, now);
  const owner = unwrap(parseEmail("owner@example.com"));
  const client = unwrap(parseClientId("https://agent.example/client.json"));
  const MINUTE = 60_000;

  // Two grants of the owner, each with a ticket for each of two
  // prototypes, stored against the order of the ids of the grants.
  async function ticketed() {
    await store.spaces.insert(landing, owner, always);
    for (const each of [pricing, hero]) {
      await store.prototypes.insert(each, always);
    }
    let digit = 0;
    for (const grant of ["g2", "g1"]) {
      await grants.upsert(grant, grantOf(grant), HOUR);
      for (const { id } of [hero, pricing]) {
        digit += 1;
        const ticket = String(digit).repeat(64);
        await store.publishingTickets.insert(
          unwrap(parsePublishingTicketId(ticket)),
          { grant: unwrap(parseGrantId(grant)), prototypeId: id },
          MINUTE,
        );
      }
    }
  }
  const left = async () =>
    (
      await pool.query(
        "SELECT grant_id, prototype_id FROM publishing_tickets ORDER BY id",
      )
    ).rows;
  const deletion = () => store.prototypes.delete(hero.id, () => START);
  const revocation = () => store.agentGrants.revoke(owner, client);

  test.each([
    ["the deletion first", [deletion, revocation]],
    ["the revocation first", [revocation, deletion]],
  ])(
    "end when their prototype is deleted beside the revocation of their grants, neither waiting for the other for ever, %s",
    async (_, writes) => {
      await ticketed();

      // The lowest grant is let go last: whichever held another thing of
      // the two first would have them wait for each other.
      const ended = await crossing<unknown>(
        "SELECT FROM authorization_grants WHERE id = 'g1' FOR UPDATE",
        writes,
      );

      expect(ended.map(({ status }) => status)).toEqual([
        "fulfilled",
        "fulfilled",
      ]);
      expect(await left()).toEqual([]);
      expect(await store.prototypes.findById(hero.id)).toBeUndefined();
      expect(await rows()).toMatchObject({ grants: 0 });
    },
  );

  test.each([
    [
      "the space of their prototypes",
      () => store.spaces.delete(landing.slug, () => START),
    ],
    ["the grants they are of", revocation],
  ])("end when %s go beside a sweep of them", async (_, removal) => {
    await ticketed();
    after(60);

    const ended = await crossing<unknown>(
      "SELECT FROM publishing_tickets WHERE id = repeat('2', 64) FOR UPDATE",
      [removal],
      // It waits for no ticket that something else holds.
      () => store.publishingTickets.deleteExpired(),
    );

    expect(ended).toMatchObject([{ status: "fulfilled" }]);
    expect(await left()).toEqual([]);
  });
  test("are not given under a grant whose revocation is under way", async () => {
    await ticketed();
    const ticket = unwrap(parsePublishingTicketId("9".repeat(64)));

    const ended = await crossing<unknown>(
      "LOCK TABLE publishing_tickets IN SHARE MODE",
      [
        revocation,
        () =>
          store.publishingTickets.insert(
            ticket,
            { grant: unwrap(parseGrantId("g1")), prototypeId: hero.id },
            MINUTE,
          ),
      ],
    );

    expect(ended).toEqual([
      { status: "fulfilled", value: true },
      { status: "fulfilled", value: { ok: false, error: "grant-not-found" } },
    ]);
    expect(await left()).toEqual([]);
  });

  test("are not given for a prototype whose deletion is under way", async () => {
    await ticketed();
    const ticket = unwrap(parsePublishingTicketId("9".repeat(64)));

    const ended = await crossing<unknown>(
      "LOCK TABLE deleted_prototypes IN SHARE MODE",
      [
        deletion,
        () =>
          store.publishingTickets.insert(
            ticket,
            { grant: unwrap(parseGrantId("g1")), prototypeId: hero.id },
            MINUTE,
          ),
      ],
    );

    expect(ended).toEqual([
      { status: "fulfilled", value: true },
      {
        status: "fulfilled",
        value: { ok: false, error: "prototype-not-found" },
      },
    ]);
    expect(await store.publishingTickets.find(ticket)).toBeUndefined();
  });
});

describe("Postgres accesses proposed that several things end at once", () => {
  const store = postgresStore(database, now);
  const owner = unwrap(parseEmail("owner@example.com"));
  const client = unwrap(parseClientId("https://agent.example/client.json"));
  const lea = unwrap(parseProposedEmail("lea@example.org"));
  const MINUTE = 60_000;
  const MOST = 3;
  const number = unwrap(parseProposalNumber("n".repeat(43)));
  const first = randomProposalNumbers.idOf(number);
  const idOf = (digit: number) =>
    unwrap(parseProposalId(String(digit).repeat(64)));
  const under = (grant: string) => ({
    grant: unwrap(parseGrantId(grant)),
    prototypeId: hero.id,
    email: lea,
  });
  const propose = (id: typeof first, grant = "g1") =>
    store.accessProposals.insert(id, under(grant), MINUTE, MOST);

  // A prototype, and two grants of its owner. Under the first, in the order
  // of their ids, an access is proposed.
  async function proposed() {
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    for (const grant of ["g2", "g1"]) {
      await grants.upsert(grant, grantOf(grant), HOUR);
    }
    await propose(first);
  }
  const proposals = async () =>
    (await pool.query("SELECT id FROM access_proposals")).rows;
  const viewers = async () =>
    (await pool.query("SELECT email FROM prototype_viewers")).rows;
  const confirmation = () =>
    confirmProposal({
      ...store,
      proposalNumbers: randomProposalNumbers,
      grantAccess: grantAccess({ ...store, journal: { record: () => {} } }),
    }).execute({ actor: owner, number });
  const deletion = () => store.prototypes.delete(hero.id, () => START);
  const revocation = () => store.agentGrants.revoke(owner, client);
  const OVER = { ok: false, error: "proposal-over" };

  test("are given by one of two confirmations at once, and the other finds nothing to confirm", async () => {
    await proposed();

    const confirmed = await crossing<unknown>(
      "SELECT FROM access_proposals FOR UPDATE",
      [confirmation, confirmation],
    );

    expect(confirmed).toMatchObject([
      { status: "fulfilled", value: { ok: true, value: { given: true } } },
      { status: "fulfilled", value: OVER },
    ]);
    expect(await viewers()).toEqual([{ email: lea }]);
    expect(await proposals()).toEqual([]);
  });

  test("are given by no confirmation that comes while the grant is being revoked", async () => {
    await proposed();

    const ended = await crossing<unknown>(
      "SELECT FROM access_proposals FOR UPDATE",
      [revocation, confirmation],
    );

    expect(ended).toEqual([
      { status: "fulfilled", value: true },
      { status: "fulfilled", value: OVER },
    ]);
    expect(await viewers()).toEqual([]);
  });

  test("are no more than so many under one grant, however many come at once", async () => {
    await proposed();

    const made = await crossing<unknown>(
      "SELECT FROM authorization_grants WHERE id = 'g1' FOR UPDATE",
      [2, 3, 4, 5].map((digit) => () => propose(idOf(digit))),
    );

    const tooMany = { ok: false, error: "too-many-proposals" };
    expect(made).toMatchObject([
      { value: { ok: true } },
      { value: { ok: true } },
      { value: tooMany },
      { value: tooMany },
    ]);
    expect(await proposals()).toHaveLength(MOST);
  });

  test.each([
    ["the deletion first", [deletion, revocation]],
    ["the revocation first", [revocation, deletion]],
  ])(
    "end with the tickets when their prototype is deleted beside the revocation of their grants, neither waiting for the other for ever, %s",
    async (_, writes) => {
      await proposed();
      // Under the last grant: tickets dealt with before proposals would have
      // it held before the first one.
      await store.publishingTickets.insert(
        unwrap(parsePublishingTicketId("a".repeat(64))),
        { grant: unwrap(parseGrantId("g2")), prototypeId: hero.id },
        MINUTE,
      );

      const ended = await crossing<unknown>(
        "SELECT FROM authorization_grants WHERE id = 'g1' FOR UPDATE",
        writes,
      );

      expect(ended.map(({ status }) => status)).toEqual([
        "fulfilled",
        "fulfilled",
      ]);
      expect(await proposals()).toEqual([]);
      expect(await rows()).toMatchObject({ grants: 0 });
      expect(await store.prototypes.findById(hero.id)).toBeUndefined();
    },
  );

  test("are not made for a grant or a prototype that is being removed", async () => {
    await proposed();
    const late = idOf(9);

    const deleted = await crossing<unknown>(
      "LOCK TABLE deleted_prototypes IN SHARE MODE",
      [deletion, () => propose(late)],
    );
    await store.prototypes.insert(pricing, always);
    const revoked = await crossing<unknown>(
      "LOCK TABLE access_proposals IN SHARE MODE",
      [
        revocation,
        () =>
          store.accessProposals.insert(
            late,
            { ...under("g1"), prototypeId: pricing.id },
            MINUTE,
            MOST,
          ),
      ],
    );

    expect(deleted).toEqual([
      { status: "fulfilled", value: true },
      {
        status: "fulfilled",
        value: { ok: false, error: "prototype-not-found" },
      },
    ]);
    expect(revoked).toEqual([
      { status: "fulfilled", value: true },
      { status: "fulfilled", value: { ok: false, error: "grant-not-found" } },
    ]);
    expect(await proposals()).toEqual([]);
  });

  test("end when their grants go beside a sweep of them, which waits for none that something else holds", async () => {
    await proposed();
    await propose(idOf(2));
    after(60);

    const ended = await crossing<unknown>(
      "SELECT FROM access_proposals WHERE id = repeat('2', 64) FOR UPDATE",
      [revocation],
      () => store.accessProposals.deleteExpired(),
    );

    expect(ended).toMatchObject([{ status: "fulfilled" }]);
    expect(await proposals()).toEqual([]);
  });
});

describe("Sweep, on Postgres", () => {
  const unused = () => Promise.reject(new Error("no file to remove"));
  const useCase = sweep({
    ...postgresStore(database, now),
    files: { removeAll: unused, remove: unused },
    clock: { now: () => instant },
    stopwatch: { elapsed: () => 0 },
  });

  test("removes what the authorization server stored for a time that is over, and nothing else", async () => {
    const short = await granted("g1");
    const long = await granted("g2");
    const mixed = await granted("g3");
    await grants.upsert("g2", grantOf("g2"), 2 * HOUR);
    await grants.upsert("g3", grantOf("g3"), 2 * HOUR);
    await refreshTokens.upsert(
      long.refresh,
      under("g2", long.refresh, "RefreshToken"),
      2 * HOUR,
    );
    await sessions.upsert("cookie-1", { jti: "cookie-1", uid: "u1" }, HOUR);
    await interactions.upsert("cookie-2", { jti: "cookie-2" }, 2 * HOUR);

    after(HOUR - 1);
    await useCase.execute();
    expect(await rows()).toEqual({ grants: 3, tokens: 9, sessions: 2 });

    after(HOUR);
    await useCase.execute();
    expect(await rows()).toEqual({ grants: 2, tokens: 1, sessions: 1 });
    after(0);
    expect(await leftOf("g1", short)).toEqual(NONE);
    expect(await leftOf("g2", long)).toEqual({
      ...NONE,
      grant: true,
      refresh: true,
    });
    expect(await leftOf("g3", mixed)).toEqual({ ...NONE, grant: true });
    expect(await interactions.find("cookie-2")).toBeDefined();
  });

  test("removes the publishing tickets that are over, and no other", async () => {
    const store = postgresStore(database, now);
    const owner = unwrap(parseEmail("owner@example.com"));
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    await grants.upsert("g1", grantOf("g1"), HOUR);
    const ticket = {
      grant: unwrap(parseGrantId("g1")),
      prototypeId: hero.id,
    };
    for (const [digit, lasts] of [
      ["a", 60_000],
      ["b", 61_000],
    ] as const) {
      const id = unwrap(parsePublishingTicketId(digit.repeat(64)));
      await store.publishingTickets.insert(id, ticket, lasts);
    }

    after(60);
    await useCase.execute();

    const { rows: left } = await pool.query(
      "SELECT id FROM publishing_tickets",
    );
    expect(left).toEqual([{ id: "b".repeat(64) }]);
  });

  test("removes the accesses proposed that nobody answered in time, each with the address it has, and no other", async () => {
    const store = postgresStore(database, now);
    const owner = unwrap(parseEmail("owner@example.com"));
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    await grants.upsert("g1", grantOf("g1"), HOUR);
    for (const [digit, name, lasts] of [
      ["a", "over", 60_000],
      ["b", "waits", 61_000],
    ] as const) {
      await store.accessProposals.insert(
        unwrap(parseProposalId(digit.repeat(64))),
        {
          grant: unwrap(parseGrantId("g1")),
          prototypeId: hero.id,
          email: unwrap(parseProposedEmail(`${name}@example.org`)),
        },
        lasts,
        2,
      );
    }

    after(60);
    await useCase.execute();

    const { rows: left } = await pool.query(
      "SELECT id, email FROM access_proposals",
    );
    expect(left).toEqual([{ id: "b".repeat(64), email: "waits@example.org" }]);
  });

  test("removes what agents spent of an allowance that began anew, and nothing else", async () => {
    const { agentAllowances } = postgresStore(database, now);
    for (const [name, lasts] of [
      ["over", 60_000],
      ["kept", 61_000],
    ] as const) {
      const client = unwrap(parseClientId(`https://agent.example/${name}`));
      await agentAllowances.spend(
        { person: unwrap(parseEmail("owner@example.com")), client },
        1,
        lasts,
      );
    }

    after(60);
    await useCase.execute();

    expect(
      (await pool.query("SELECT client_id FROM agent_allowances")).rows,
    ).toEqual([{ client_id: "https://agent.example/kept" }]);
  });

  test("ends two sweeps at once of many rows, with what is past its time gone and nothing else", async () => {
    const MANY = 40;
    for (let n = 0; n < MANY; n++) {
      await granted(`over-${n}`);
      await sessions.upsert(`cookie-${n}`, { jti: `cookie-${n}` }, HOUR);
    }
    const mixed = await granted("mixed");
    await grants.upsert("mixed", grantOf("mixed"), 2 * HOUR);
    const kept = await granted("kept");
    await grants.upsert("kept", grantOf("kept"), 2 * HOUR);
    for (const [storage, id, kind] of [
      [codes, kept.code, "AuthorizationCode"],
      [accessTokens, kept.access, "AccessToken"],
      [refreshTokens, kept.refresh, "RefreshToken"],
    ] as const) {
      await storage.upsert(id, under("kept", id, kind), 2 * HOUR);
    }
    await sessions.upsert("cookie-kept", { jti: "cookie-kept" }, 2 * HOUR);
    const second = new Pool({ connectionString: inject("databaseUrl") });
    onTestFinished(() => second.end());
    const other = sweep({
      ...postgresStore(postgresDatabase(second), now),
      files: { removeAll: unused, remove: unused },
      clock: { now: () => instant },
      stopwatch: { elapsed: () => 0 },
    });
    after(HOUR);

    await Promise.all([useCase.execute(), other.execute()]);

    expect(await rows()).toEqual({ grants: 2, tokens: 3, sessions: 1 });
    after(0);
    expect(await leftOf("kept", kept)).toEqual(ALL);
    expect(await leftOf("mixed", mixed)).toEqual({ ...NONE, grant: true });
    expect(await sessions.find("cookie-kept")).toBeDefined();
  });

  test("leaves a row that something else holds to it, without waiting", async () => {
    const ids = await granted("g1");
    await grants.upsert("g1", grantOf("g1"), 2 * HOUR);
    await sessions.upsert("cookie-1", { jti: "cookie-1" }, HOUR);
    await sessions.upsert("cookie-2", { jti: "cookie-2" }, HOUR);
    const holder = await elsewhere.connect();
    onTestFinished(async () => {
      await holder.query("ROLLBACK");
      holder.release();
    });
    await holder.query("BEGIN");
    await holder.query(
      "SELECT FROM authorization_tokens WHERE id = $1 FOR UPDATE",
      [sha256(ids.refresh)],
    );
    await holder.query(
      "SELECT FROM authorization_sessions WHERE id = $1 FOR UPDATE",
      [sha256("cookie-2")],
    );
    after(HOUR);

    await useCase.execute();

    expect(await rows()).toEqual({ grants: 1, tokens: 1, sessions: 1 });
    after(0);
    expect(await leftOf("g1", ids)).toEqual({
      ...NONE,
      grant: true,
      refresh: true,
    });
    expect(await sessions.find("cookie-2")).toBeDefined();
  });

  test("waits for whoever is removing a grant before it removes a token of it", async () => {
    await granted("g1");
    await grants.upsert("g1", grantOf("g1"), 2 * HOUR);
    after(HOUR);

    const swept = await crossing(
      "SELECT FROM authorization_grants FOR UPDATE",
      [() => useCase.execute()],
      async () => {
        expect(await rows()).toEqual({ grants: 1, tokens: 3, sessions: 0 });
      },
    );

    expect(swept).toMatchObject([{ status: "fulfilled" }]);
    expect(await rows()).toEqual({ grants: 1, tokens: 0, sessions: 0 });
  });
});
