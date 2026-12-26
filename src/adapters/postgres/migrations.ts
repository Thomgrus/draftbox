import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate as applyMigrations } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { withoutValues } from "./failure.ts";
import type { DatabaseUrl } from "./settings.ts";

// What drizzle-kit writes, found from this file, which the sources and
// what mise run build compiles keep at the same depth: wherever the
// process runs from.
const MIGRATIONS = fileURLToPath(
  new URL("../../../db/drizzle", import.meta.url),
);

// Applies the migrations that the database at url has not seen yet, on a
// connection of its own that it lets go of: an installation may allow
// few. Fails as the repositories do, when the connection does not come
// within patience milliseconds or Postgres refuses a migration.
export async function migrate(
  url: DatabaseUrl,
  patience: number,
): Promise<void> {
  const pool = new Pool({
    connectionString: url,
    connectionTimeoutMillis: patience,
    max: 1,
  });
  try {
    await applyMigrations(drizzle(pool), { migrationsFolder: MIGRATIONS });
  } catch (error) {
    throw withoutValues(error);
  } finally {
    await pool.end();
  }
}
