import { inspect } from "node:util";
import { sql } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, describe, expect, inject, test } from "vitest";
import { postgresDatabase } from "../../../src/adapters/postgres/database.ts";
import {
  ConnectionFailure,
  PostgresRefusal,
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
