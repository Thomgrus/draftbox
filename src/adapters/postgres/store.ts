import { Pool } from "pg";
import { type Database, postgresDatabase } from "./database.ts";
import { postgresPassRepository } from "./pass-repository.ts";
import { postgresPrototypeRepository } from "./prototype-repository.ts";
import { postgresPrototypeSessionRepository } from "./prototype-session-repository.ts";
import { postgresPrototypeVersionRepository } from "./prototype-version-repository.ts";
import { postgresSessionRepository } from "./session-repository.ts";
import type { DatabaseUrl } from "./settings.ts";
import { postgresSpaceAccessRepository } from "./space-access-repository.ts";
import { postgresSpaceRepository } from "./space-repository.ts";

// The repositories of one database, which see each other's writes.
export function postgresStore(database: Database) {
  return {
    spaces: postgresSpaceRepository(database),
    access: postgresSpaceAccessRepository(database),
    prototypes: postgresPrototypeRepository(database),
    versions: postgresPrototypeVersionRepository(database),
    sessions: postgresSessionRepository(database),
    prototypeSessions: postgresPrototypeSessionRepository(database),
    passes: postgresPassRepository(database),
  };
}

// The repositories of the database at an address, which connects when it
// is first asked and gives up on a connection it does not get within
// patience milliseconds. Tells report of a connection that breaks while it
// waits to be used: left untold, that would stop the whole process.
export function openPostgres(
  url: DatabaseUrl,
  patience: number,
  report: (error: unknown) => void,
) {
  const pool = new Pool({
    connectionString: url,
    connectionTimeoutMillis: patience,
  });
  pool.on("error", report);
  return {
    store: postgresStore(postgresDatabase(pool)),
    // Fails when the database does not answer a query. One that asks for
    // nothing still goes there and back: a connection kept from before is
    // no proof that the database is still there.
    async ask(): Promise<void> {
      await pool.query("");
    },
    close: () => pool.end(),
  };
}
