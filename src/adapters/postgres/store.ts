import type { Database } from "./database.ts";
import { postgresPassRepository } from "./pass-repository.ts";
import { postgresPrototypeRepository } from "./prototype-repository.ts";
import { postgresPrototypeSessionRepository } from "./prototype-session-repository.ts";
import { postgresPrototypeVersionRepository } from "./prototype-version-repository.ts";
import { postgresSessionRepository } from "./session-repository.ts";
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
