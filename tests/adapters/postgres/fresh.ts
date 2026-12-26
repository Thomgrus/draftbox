import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { getTableName, is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { Pool } from "pg";
import { z } from "zod";
import * as schema from "../../../src/adapters/postgres/schema.ts";

// A database of its own, with nothing in it, on the Postgres at url, under
// a name that nothing else uses. Resolves to its address, at which each
// connection goes by the name it gives, and to how many are open there,
// what it holds and how to let go of it.
export async function freshDatabase(url: string) {
  const name = `draftbox_${randomUUID().replaceAll("-", "_")}`;
  const server = new Pool({ connectionString: url });
  await server.query(`CREATE DATABASE ${name}`);
  const address = new URL(url);
  address.pathname = `/${name}`;
  const pool = new Pool({ connectionString: address.href });
  address.searchParams.set("application_name", name);
  return {
    url: address.href,
    // The connections to it of whoever goes by its name.
    async connections() {
      const { rows } = await server.query(
        "SELECT pid FROM pg_stat_activity WHERE application_name = $1",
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
        .catch(() => ({ rows: [] }));
      return rows.length;
    },
    async close() {
      await pool.end();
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
