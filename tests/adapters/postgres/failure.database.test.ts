import { once } from "node:events";
import { connect } from "node:net";
import { inspect } from "node:util";
import { DrizzleQueryError, sql } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, describe, expect, inject, test } from "vitest";
import { postgresDatabase } from "../../../src/adapters/postgres/database.ts";
import {
  ConnectionFailure,
  PostgresRefusal,
  pgFailure,
  QueryFailure,
  withoutValues,
} from "../../../src/adapters/postgres/failure.ts";
import { spaces } from "../../../src/adapters/postgres/schema.ts";
import { freePort } from "../../run-resources.ts";

const pool = new Pool({ connectionString: inject("databaseUrl") });
const database = postgresDatabase(pool);

afterAll(() => pool.end());

const EMAIL = "someone@example.com";
// A space that the database refuses, for its slug, after it has read the
// whole row.
const refused = {
  slug: "refused",
  name: "Refused",
  ownerEmail: EMAIL,
  createdAt: new Date(),
};
const INSERT =
  'insert into "spaces" ("slug", "name", "owner_email", "created_at") values ($1, $2, $3, $4)';

// What was thrown, and everything it holds, as a person could read it.
const whole = (error: unknown) =>
  inspect(error, { depth: Infinity, showHidden: true });

function thrown(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error("did not fail");
    },
    (error: unknown) => error,
  );
}

// A query that Drizzle failed, for a row that Postgres spells in the
// detail of its refusal.
const refusedRow = () => thrown(database.insert(spaces).values(refused));

describe("withoutValues", () => {
  test("keeps what names a refusal of a query that Drizzle failed, and the query, and none of the row", async () => {
    const error = await refusedRow();

    const clean = withoutValues(error);

    expect(whole(error)).toContain(EMAIL);
    expect(clean).toBeInstanceOf(PostgresRefusal);
    expect(clean).toMatchObject({
      message: "23514",
      severity: "ERROR",
      code: "23514",
      schema: "public",
      table: "spaces",
      column: undefined,
      dataType: undefined,
      constraint: "spaces_slug_format",
      routine: "ExecConstraints",
      query: INSERT,
    });
    expect(whole(clean)).not.toContain(EMAIL);
  });

  test("keeps none of a value that Postgres spells in its message", async () => {
    const error = await thrown(database.execute(sql`select ${EMAIL}::integer`));

    const clean = withoutValues(error);

    expect(whole(error)).toContain(EMAIL);
    expect(clean).toMatchObject({
      message: "22P02",
      code: "22P02",
      routine: expect.any(String),
      query: "select $1::integer",
    });
    expect(whole(clean)).not.toContain(EMAIL);
  });

  test("keeps what names a refusal that Postgres gave without Drizzle, and none of the row", async () => {
    const error = await thrown(
      pool.query(
        "INSERT INTO spaces (slug, name, owner_email, created_at) VALUES ($1, $2, $3, $4)",
        [refused.slug, refused.name, refused.ownerEmail, refused.createdAt],
      ),
    );

    const clean = withoutValues(error);

    expect(clean).toBeInstanceOf(PostgresRefusal);
    expect(clean).toMatchObject({
      code: "23514",
      constraint: "spaces_slug_format",
      query: undefined,
    });
    expect(whole(clean)).not.toContain(EMAIL);
  });

  test.each([
    [
      "the cause of another error",
      (e: unknown) => new Error("x", { cause: e }),
    ],
    [
      "the cause of the cause of another error",
      (e: unknown) => new Error("x", { cause: new Error("y", { cause: e }) }),
    ],
    [
      "one of the errors of an AggregateError",
      (e: unknown) => new AggregateError([new Error("y"), e]),
    ],
  ])("finds a query that Drizzle failed as %s", async (_, wrap) => {
    const error = wrap(await refusedRow());

    const clean = withoutValues(error);

    expect(whole(error)).toContain(EMAIL);
    expect(clean).toBeInstanceOf(PostgresRefusal);
    expect(clean).toMatchObject({ code: "23514", query: INSERT });
    expect(whole(clean)).not.toContain(EMAIL);
  });

  test("keeps the query and the cause of a query that failed before Postgres answered, and none of its values", async () => {
    const nowhere = new Pool({
      connectionString: `postgres://postgres:postgres@127.0.0.1:${await freePort()}/postgres`,
    });
    const error = await thrown(
      postgresDatabase(nowhere).insert(spaces).values(refused),
    );
    await nowhere.end();

    const clean = withoutValues(error);

    expect(whole(error)).toContain(EMAIL);
    expect(clean).toBeInstanceOf(QueryFailure);
    expect(clean).toMatchObject({
      message: "",
      query: INSERT,
      cause: expect.any(ConnectionFailure),
    });
    expect(clean).toMatchObject({
      cause: {
        message: expect.stringMatching(/^connect ECONNREFUSED /),
        code: "ECONNREFUSED",
        syscall: "connect",
      },
    });
    expect(whole(clean)).not.toContain(EMAIL);
  });

  test("keeps none of a value that pg spells in its own message, as it fails to send it", async () => {
    // pg asks a value how to send it, and fails on one that answers itself,
    // with the value as it spells itself.
    const itself = { toPostgres: () => itself, toString: () => EMAIL };
    const error = await thrown(database.execute(sql`select ${itself}`));

    const clean = withoutValues(error);

    expect(whole(error)).toContain(EMAIL);
    expect(clean).toBeInstanceOf(QueryFailure);
    expect(clean).toMatchObject({
      query: "select $1",
      cause: { message: "", code: undefined, syscall: undefined },
    });
    expect(whole(clean)).not.toContain(EMAIL);
  });

  test.each([
    "timeout exceeded when trying to connect",
    "Connection terminated due to connection timeout",
    "Cannot use a pool after calling end on the pool",
    "Connection terminated unexpectedly",
    "Connection terminated",
    "timeout expired",
    "Query read timeout",
    "Client has encountered a connection error and is not queryable",
    "Client was closed and is not queryable",
    "Password must be a string",
    "The server does not support SSL connections",
    "There was an error establishing an SSL connection",
    "SASL: SCRAM-SERVER-FIRST-MESSAGE: client password must be a string",
    "SASL: SCRAM-SERVER-FIRST-MESSAGE: client password must be a non-empty string",
    "SASL: Mechanism SCRAM-SHA-256-PLUS requires a certificate",
    "SASL: SCRAM-SERVER-FINAL-MESSAGE: server signature does not match",
  ])("keeps what pg tells of a query that failed on its side: %s", (text) => {
    const error = new DrizzleQueryError("select 1", [], new Error(text));

    expect(withoutValues(error)).toMatchObject({
      query: "select 1",
      cause: { message: text },
    });
  });

  test("keeps no other message of a query that failed on the side of pg", () => {
    const error = new DrizzleQueryError(
      "select $1",
      [EMAIL],
      new Error(`Connection terminated ${EMAIL}`),
    );

    const clean = withoutValues(error);

    expect(clean).toMatchObject({ cause: { message: "" } });
    expect(whole(clean)).not.toContain(EMAIL);
  });

  test.each([
    ["an error", new Error("other")],
    ["what is no error", "other"],
  ])("leaves %s of something else as it is", (_, error) => {
    expect(withoutValues(error)).toBe(error);
  });

  test("leaves as it is an error whose causes go round", () => {
    const first = new Error("first");
    const second = new Error("second", { cause: first });
    first.cause = second;

    expect(withoutValues(first)).toBe(first);
  });
});

describe("pgFailure", () => {
  // What Node fails with when no address answers of a host that has one of
  // each family, as localhost often has: the failure at each, and of the
  // whole only the code of the first.
  async function eachFamilyRefused() {
    const port = await freePort();
    const socket = connect(port, "127.0.0.1");
    const [inFour] = await once(socket, "error");
    // What the allow-list keeps nothing of.
    inFour.kept = "secret-of-the-failure";
    const inSix = Object.assign(
      new Error(`connect ECONNREFUSED ::1:${port}`),
      { errno: inFour.errno, code: "ECONNREFUSED", syscall: "connect" },
      { address: "::1", port },
    );
    const aggregate = Object.assign(new AggregateError([inSix, inFour]), {
      code: "ECONNREFUSED",
    });
    return { aggregate, port };
  }

  test("keeps what Node tells of the connection at each address of a host", async () => {
    const { aggregate, port } = await eachFamilyRefused();

    const failure = pgFailure(aggregate);

    expect(failure).toBeInstanceOf(ConnectionFailure);
    expect(failure).toMatchObject({
      message: "",
      code: "ECONNREFUSED",
      address: undefined,
      errors: [
        {
          message: `connect ECONNREFUSED ::1:${port}`,
          code: "ECONNREFUSED",
          syscall: "connect",
          address: "::1",
          port,
        },
        {
          message: `connect ECONNREFUSED 127.0.0.1:${port}`,
          code: "ECONNREFUSED",
          syscall: "connect",
          address: "127.0.0.1",
          port,
        },
      ],
    });
    expect(Reflect.get(failure, "errors")).toEqual([
      expect.any(ConnectionFailure),
      expect.any(ConnectionFailure),
    ]);
    expect(whole(aggregate)).toContain("secret-of-the-failure");
    expect(whole(failure)).not.toContain("secret-of-the-failure");
  });

  test("keeps the failure at no address of a connection that failed once", async () => {
    const port = await freePort();
    const socket = connect(port, "127.0.0.1");
    const [refused] = await once(socket, "error");

    expect(pgFailure(refused)).toMatchObject({ errors: undefined });
  });
});
