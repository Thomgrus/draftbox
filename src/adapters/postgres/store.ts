import { Pool } from "pg";
import { type Database, postgresDatabase } from "./database.ts";
import { withoutValues } from "./failure.ts";
import { postgresPassRepository } from "./pass-repository.ts";
import { postgresPrototypeRepository } from "./prototype-repository.ts";
import { postgresPrototypeSessionRepository } from "./prototype-session-repository.ts";
import { postgresPrototypeVersionRepository } from "./prototype-version-repository.ts";
import { postgresSessionRepository } from "./session-repository.ts";
import type { DatabaseUrl } from "./settings.ts";
import { postgresSpaceAccessRepository } from "./space-access-repository.ts";
import { postgresSpaceRepository } from "./space-repository.ts";

// The repository, each of whose methods fails as withoutValues tells.
function guarded<T extends object>(repository: T): T {
  const methods = Object.entries(repository).map(([name, method]) => [
    name,
    async (...args: unknown[]) => {
      try {
        return await method(...args);
      } catch (error) {
        throw withoutValues(error);
      }
    },
  ]);
  return { ...repository, ...Object.fromEntries(methods) };
}

// The repositories of one database, which see each other's writes.
export function postgresStore(database: Database) {
  return {
    spaces: guarded(postgresSpaceRepository(database)),
    access: guarded(postgresSpaceAccessRepository(database)),
    prototypes: guarded(postgresPrototypeRepository(database)),
    versions: guarded(postgresPrototypeVersionRepository(database)),
    sessions: guarded(postgresSessionRepository(database)),
    prototypeSessions: guarded(postgresPrototypeSessionRepository(database)),
    passes: guarded(postgresPassRepository(database)),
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
  pool.on("error", (error) => report(withoutValues(error)));
  return {
    store: postgresStore(postgresDatabase(pool)),
    // Fails when the database does not answer a query. One that asks for
    // nothing still goes there and back: a connection kept from before is
    // no proof that the database is still there.
    async ask(): Promise<void> {
      await pool.query("").catch((error: unknown) => {
        throw withoutValues(error);
      });
    },
    close: () => pool.end(),
  };
}
