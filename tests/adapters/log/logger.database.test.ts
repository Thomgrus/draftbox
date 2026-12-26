import { Pool } from "pg";
import { afterAll, describe, expect, inject, test } from "vitest";
import { postgresDatabase } from "../../../src/adapters/postgres/database.ts";
import { spaces } from "../../../src/adapters/postgres/schema.ts";
import { recorder } from "./records.ts";

const pool = new Pool({ connectionString: inject("databaseUrl") });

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

describe("logger, of what the database refuses", () => {
  test("writes a query that Drizzle failed with the query, and none of its parameters or of the row", async () => {
    const { log, lines, records } = recorder();

    const error = await postgresDatabase(pool)
      .insert(spaces)
      .values(refused)
      .catch((e: unknown) => e);
    log.error({ err: error }, "draftbox reports an error");

    const query =
      'insert into "spaces" ("slug", "name", "owner_email", "created_at") values ($1, $2, $3, $4)';
    expect(records()).toMatchObject([
      {
        err: {
          type: "DrizzleQueryError",
          message: `Failed query: ${query}`,
          stack: expect.stringMatching(
            new RegExp(`^Error: Failed query: ${RegExp.escape(query)}\n +at `),
          ),
          query,
          params: "[Redacted]",
          cause: {
            type: "DatabaseError",
            code: "23514",
            constraint: "spaces_slug_format",
            detail: "[Redacted]",
          },
        },
      },
    ]);
    expect(lines.join("")).not.toContain(EMAIL);
  });

  test("writes what Postgres refuses with none of the row", async () => {
    const { log, lines, records } = recorder();

    const error = await pool
      .query(
        "INSERT INTO spaces (slug, name, owner_email, created_at) VALUES ($1, $2, $3, $4)",
        Object.values(refused),
      )
      .catch((e: unknown) => e);
    log.error({ err: error }, "draftbox reports an error");

    expect(records()).toMatchObject([
      {
        err: {
          type: "DatabaseError",
          code: "23514",
          constraint: "spaces_slug_format",
          detail: "[Redacted]",
        },
      },
    ]);
    expect(lines.join("")).not.toContain(EMAIL);
  });
});
