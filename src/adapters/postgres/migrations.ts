import { fileURLToPath } from "node:url";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate as applyMigrations } from "drizzle-orm/node-postgres/migrator";
import { pgFailure, withoutValues } from "./failure.ts";
import type { DatabaseUrl } from "./settings.ts";
import { Connections } from "./store.ts";

// What drizzle-kit writes, found from this file, which the sources and
// what mise run build compiles keep at the same depth: wherever the
// process runs from.
const MIGRATIONS = fileURLToPath(
  new URL("../../../db/drizzle", import.meta.url),
);

// The advisory lock that one migration of a database holds at a time:
// Drizzle reads which migrations are applied before its transaction, so
// two at once would both apply the same.
export const MIGRATION_LOCK = 0x6472_6166;

// In milliseconds.
export type MigrationTimes = {
  // How long the database has to take the connection.
  readonly patience: number;
  // How long a migration waits for another to end.
  readonly wait: number;
  // How long a statement of a migration waits for a lock that the
  // application holds, before the migration fails and can be tried again:
  // meanwhile, every query of the application that needs the same lock
  // waits behind it.
  readonly lock: number;
};

// The failure, holding no value of a query, nor the password of the
// database, which pg keeps on some of its errors.
function scrubbed(error: unknown): unknown {
  const kept = withoutValues(error);
  return kept === error ? pgFailure(error) : kept;
}

// Applies the migrations in folder that the database at url has not seen
// yet, on a connection of its own that it lets go of: an installation may
// allow few. Fails as the repositories do, when the connection does not
// come in time, another migration does not end in time, or Postgres
// refuses a migration or the lock it waits for; and without naming a file
// when it cannot read the migrations. Tells report, as well, of the
// connection breaking.
export async function migrate(
  url: DatabaseUrl,
  times: MigrationTimes,
  report: (error: unknown) => void,
  folder = MIGRATIONS,
): Promise<void> {
  try {
    readMigrationFiles({ migrationsFolder: folder });
  } catch {
    throw new Error("draftbox cannot read its migrations");
  }
  const pool = new Connections(
    {
      connectionString: url,
      connectionTimeoutMillis: times.patience,
      max: 1,
    },
    report,
  );
  try {
    // Fails as pgFailure tells: Connections sees to it.
    const client = await pool.connect();
    // The pool hears of a break only once the connection is back in it.
    client.on("error", (error) => report(pgFailure(error)));
    try {
      // Postgres waits for an advisory lock as for any other, as long as
      // lock_timeout says. The lock goes with the connection.
      const timeout = "SELECT set_config('lock_timeout', $1, false)";
      await client.query(timeout, [`${times.wait}ms`]);
      await client.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK]);
      await client.query(timeout, [`${times.lock}ms`]);
      await applyMigrations(drizzle({ client }), { migrationsFolder: folder });
    } catch (error) {
      throw scrubbed(error);
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}
