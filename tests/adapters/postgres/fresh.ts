import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { getTableName, is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { DatabaseError, Pool } from "pg";
import { z } from "zod";
import * as schema from "../../../src/adapters/postgres/schema.ts";

// How long the connections of what let go of the database are waited for:
// Postgres shows each a moment after its client closed it. Less than the
// time after which a pool closes by itself one that it was left with, so
// that a pool nobody closed is still found out.
export const LET_GO = { timeout: 5_000 };

const NONE = new Set(["42P01", "3F000"]);

// A database of its own, with nothing in it, on the Postgres at url, under
// a name that nothing else uses. Resolves to its address, at which each
// connection goes by the name it gives, and to how many are open there,
// what they wait for, what it holds and how to let go of it.
export async function freshDatabase(url: string) {
  const name = `draftbox_${randomUUID().replaceAll("-", "_")}`;
  const server = new Pool({ connectionString: url });
  await server.query(`CREATE DATABASE ${name}`);
  const address = new URL(url);
  address.pathname = `/${name}`;
  const unnamed = address.href;
  const pool = new Pool({ connectionString: unnamed });
  // Postgres may still have a connection that its client closed when the
  // database is dropped, and says that it ends it: nobody waits for it.
  pool.on("error", () => {});
  address.searchParams.set("application_name", name);
  return {
    url: address.href,
    // Its address, for connections that go by no name.
    unnamed,
    // The connections to it of whoever goes by its name.
    async connections() {
      const { rows } = await server.query(
        "SELECT pid FROM pg_stat_activity WHERE application_name = $1",
        [name],
      );
      return rows.length;
    },
    // How many of those connections wait for a lock.
    async waiting() {
      const { rows } = await server.query(
        "SELECT pid FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock'",
        [name],
      );
      return rows.length;
    },
    // The tables of the application it holds.
    async tables() {
      const { rows } = await pool.query(
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public'",
      );
      return z
        .array(z.object({ tablename: z.string() }))
        .parse(rows)
        .map((row) => row.tablename)
        .sort();
    },
    // How many migrations were applied to it: none before the first.
    async migrations() {
      const { rows } = await pool
        .query("SELECT hash FROM drizzle.__drizzle_migrations")
        .catch((error: unknown) => {
          // No schema or no table of migrations: none was applied.
          if (error instanceof DatabaseError && NONE.has(error.code ?? "")) {
            return { rows: [] };
          }
          throw error;
        });
      return rows.length;
    },
    async close() {
      await pool.end();
      // Left there, those of a few runs of Stryker on one server slow it down
      // until the tests run out of time, whatever the mutant.
      await server.query(`DROP DATABASE ${name} WITH (FORCE)`);
      await server.end();
    },
  };
}

// How many migrations drizzle-kit wrote in db/drizzle.
export async function writtenMigrations(): Promise<number> {
  const journal = z
    .object({ entries: z.array(z.unknown()) })
    .parse(JSON.parse(await readFile("db/drizzle/meta/_journal.json", "utf8")));
  return journal.entries.length;
}

// The tables that the schema declares.
export function schemaTables(): string[] {
  return Object.values(schema)
    .filter((each) => is(each, PgTable))
    .map((table) => getTableName(table))
    .sort();
}
