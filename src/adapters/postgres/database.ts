import { drizzle } from "drizzle-orm/node-postgres";
import type { Pool } from "pg";
import * as schema from "./relations.ts";

export function postgresDatabase(pool: Pool) {
  return drizzle(pool, { schema });
}

export type Database = ReturnType<typeof postgresDatabase>;

// What a repository writes through inside a transaction of the database.
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

// A transaction of a repository locks a row and then reads: it needs each
// statement to see what was committed before it.
export const LOCK_THEN_READ = { isolationLevel: "read committed" } as const;
