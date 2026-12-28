import { hash } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import Provider from "oidc-provider";
import { Pool } from "pg";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  test,
  vi,
} from "vitest";
import { z } from "zod";
import {
  NotStoredError,
  postgresAuthorizationAdapter,
  WITHOUT_UNSTORED_KINDS,
} from "../../../src/adapters/postgres/authorization-adapter.ts";
import { postgresDatabase } from "../../../src/adapters/postgres/database.ts";

// oidc-provider itself, set up for this test alone, on the storage: what
// its token endpoint answers tells whether the storage gives it what it
// expects. How the application sets it up is not what is tested.

const pool = new Pool({ connectionString: inject("databaseUrl") });
// Holds locks from a connection of its own.
const elsewhere = new Pool({ connectionString: inject("databaseUrl") });

const CLIENT = "agent";
const REDIRECT = "http://127.0.0.1:7777/callback";
const ACCOUNT = "owner@example.com";
const VERIFIER = "v".repeat(43);

const storage = postgresAuthorizationAdapter(postgresDatabase(pool));
const provider = new Provider("http://localhost", {
  adapter: storage,
  features: WITHOUT_UNSTORED_KINDS,
  clients: [
    {
      client_id: CLIENT,
      token_endpoint_auth_method: "none",
      redirect_uris: [REDIRECT],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    },
  ],
  findAccount: (_, id) => ({ accountId: id, claims: () => ({ sub: id }) }),
  rotateRefreshToken: true,
  issueRefreshToken: () => true,
});
const server = createServer(provider.callback());
let origin: string;

beforeAll(async () => {
  // The provider warns, on standard error, that its keys are those of a
  // quick start.
  await once(server.listen(0, "127.0.0.1"), "listening");
  const { port }: AddressInfo = z
    .object({ port: z.number(), address: z.string(), family: z.string() })
    .parse(server.address());
  origin = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  server.close();
  await once(server, "close");
  await pool.end();
  await elsewhere.end();
});

beforeEach(async () => {
  await pool.query(
    `TRUNCATE authorization_grants, authorization_tokens,
       authorization_sessions CASCADE`,
  );
});

// What the person approved, and the code the agent is sent for it: what
// the authorization endpoint stores once it is mounted.
async function approved(): Promise<string> {
  const client = await provider.Client.find(CLIENT);
  if (client === undefined) throw new Error("no client");
  const grant = new provider.Grant({ accountId: ACCOUNT, clientId: CLIENT });
  grant.addOIDCScope("openid");
  const grantId = await grant.save();
  const code = new provider.AuthorizationCode({
    accountId: ACCOUNT,
    client,
    grantId,
    gty: "authorization_code",
    scope: "openid",
    redirectUri: REDIRECT,
    codeChallenge: hash("sha256", VERIFIER, "base64url"),
    codeChallengeMethod: "S256",
  });
  return code.save();
}

const Tokens = z.object({
  access_token: z.string(),
  refresh_token: z.string(),
});

async function ask(form: Record<string, string>) {
  const response = await fetch(`${origin}/token`, {
    method: "POST",
    body: new URLSearchParams({ client_id: CLIENT, ...form }),
  });
  return { status: response.status, body: await response.json() };
}

const exchange = (code: string) =>
  ask({
    grant_type: "authorization_code",
    code,
    code_verifier: VERIFIER,
    redirect_uri: REDIRECT,
  });

const refresh = (token: string) =>
  ask({ grant_type: "refresh_token", refresh_token: token });

const refused = { status: 400, body: { error: "invalid_grant" } };
const refusal = expect.objectContaining({
  status: 400,
  body: expect.objectContaining({ error: "invalid_grant" }),
});

async function rows() {
  const { rows: counted } = await pool.query(
    `SELECT (SELECT count(*)::int FROM authorization_grants) AS grants,
            (SELECT count(*)::int FROM authorization_tokens) AS tokens`,
  );
  return counted[0];
}

describe("oidc-provider on the Postgres authorization adapter", () => {
  test("gives tokens for a code, new ones for the refresh token, and keeps none of them as they are", async () => {
    const code = await approved();

    const first = await exchange(code);
    expect(first).toMatchObject({ status: 200 });
    const { access_token, refresh_token } = Tokens.parse(first.body);
    const second = await refresh(refresh_token);
    expect(second).toMatchObject({ status: 200 });
    const rotated = Tokens.parse(second.body);

    expect(rotated.refresh_token).not.toBe(refresh_token);
    expect(rotated.access_token).not.toBe(access_token);
    expect(await provider.AccessToken.find(rotated.access_token)).toMatchObject(
      { accountId: ACCOUNT, clientId: CLIENT },
    );
    // The code, used, the two access tokens and the two refresh tokens,
    // one used.
    expect(await rows()).toEqual({ grants: 1, tokens: 5 });
    const { rows: kept } = await pool.query(
      "SELECT json_agg(t)::text AS all FROM authorization_tokens t",
    );
    for (const secret of [
      code,
      access_token,
      refresh_token,
      rotated.access_token,
      rotated.refresh_token,
    ]) {
      expect(kept[0].all).not.toContain(secret);
    }
  });

  test("tells no client of what it would store in a kind that is not kept", async () => {
    const response = await fetch(`${origin}/.well-known/openid-configuration`);

    const told = z.record(z.string(), z.unknown()).parse(await response.json());
    expect(told).toHaveProperty("token_endpoint");
    expect(told).not.toHaveProperty("pushed_authorization_request_endpoint");
    expect(told).not.toHaveProperty("dpop_signing_alg_values_supported");
  });

  test("reads of a session found by its uid whose it is and what it granted, and cannot store or destroy it", async () => {
    const iat = Math.floor(Date.now() / 1000);
    await storage("Session").upsert(
      "cookie-1",
      {
        jti: "cookie-1",
        kind: "Session",
        uid: "u1",
        iat,
        exp: iat + 3600,
        accountId: ACCOUNT,
        authorizations: { [CLIENT]: { sid: "s1", grantId: "g1" } },
      },
      3600,
    );

    const session = await provider.Session.findByUid("u1");

    // What the provider reads of one: when it resumes a request, and when
    // it checks a token that ends with its session.
    expect(session).toMatchObject({ accountId: ACCOUNT, uid: "u1" });
    expect(session?.grantIdFor(CLIENT)).toBe("g1");
    await expect(session?.save(3600)).rejects.toBeInstanceOf(NotStoredError);
    await expect(session?.destroy()).rejects.toBeInstanceOf(NotStoredError);
    const { rows: kept } = await pool.query(
      "SELECT count(*)::int AS sessions FROM authorization_sessions",
    );
    expect(kept).toEqual([{ sessions: 1 }]);
  });

  test("ends the grant when a refresh token that was used comes back", async () => {
    const first = Tokens.parse((await exchange(await approved())).body);
    const second = Tokens.parse((await refresh(first.refresh_token)).body);

    expect(await refresh(first.refresh_token)).toMatchObject(refused);

    expect(await refresh(second.refresh_token)).toMatchObject(refused);
    expect(
      await provider.AccessToken.find(second.access_token),
    ).toBeUndefined();
    expect(await rows()).toEqual({ grants: 0, tokens: 0 });
  });

  test("ends the grant when a code that was used comes back", async () => {
    const code = await approved();
    const first = Tokens.parse((await exchange(code)).body);

    expect(await exchange(code)).toMatchObject(refused);

    expect(await refresh(first.refresh_token)).toMatchObject(refused);
    expect(await rows()).toEqual({ grants: 0, tokens: 0 });
  });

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

  // Sends the same request twice, and holds both where they use up what
  // they sent, each having read it unused.
  async function twice<Answer>(send: () => Promise<Answer>) {
    const holder = await elsewhere.connect();
    await holder.query("BEGIN");
    await holder.query("SELECT FROM authorization_tokens FOR UPDATE");
    try {
      const sent = [send(), send()];
      await waiting(2);
      await holder.query("ROLLBACK");
      return await Promise.all(sent);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
  }

  test("gives tokens to one at most of two requests that send the same code at once, and ends the grant", async () => {
    const code = await approved();

    const answers = await twice(() => exchange(code));

    expect(answers).toContainEqual(refusal);
    const [given, ...others] = answers.filter(({ status }) => status !== 400);
    expect(others).toEqual([]);
    // The one that used the code up stores its tokens after the other
    // ended the grant, or before: it is refused, or given tokens that are
    // gone.
    if (given !== undefined) {
      const tokens = Tokens.parse(given.body);
      expect(await refresh(tokens.refresh_token)).toMatchObject(refused);
    }
    expect(await rows()).toEqual({ grants: 0, tokens: 0 });
  });

  test("gives tokens to one at most of two requests that send the same refresh token at once, and ends the grant", async () => {
    const first = Tokens.parse((await exchange(await approved())).body);

    const answers = await twice(() => refresh(first.refresh_token));

    expect(answers).toContainEqual(refusal);
    const [given, ...others] = answers.filter(({ status }) => status !== 400);
    expect(others).toEqual([]);
    if (given !== undefined) {
      const tokens = Tokens.parse(given.body);
      expect(await refresh(tokens.refresh_token)).toMatchObject(refused);
    }
    expect(await rows()).toEqual({ grants: 0, tokens: 0 });
  });
});
