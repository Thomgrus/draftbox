import type { SQL } from "drizzle-orm";
import { Pool, type PoolClient, type PoolConfig } from "pg";
import { type Database, postgresDatabase } from "./database.ts";
import { pgFailure, withoutValues } from "./failure.ts";
import { postgresPassRepository } from "./pass-repository.ts";
import { postgresPrototypeRepository } from "./prototype-repository.ts";
import { postgresPrototypeSessionRepository } from "./prototype-session-repository.ts";
import { postgresPrototypeVersionRepository } from "./prototype-version-repository.ts";
import { postgresSessionRepository } from "./session-repository.ts";
import type { DatabaseUrl } from "./settings.ts";
import { postgresSpaceAccessRepository } from "./space-access-repository.ts";
import { postgresSpaceRepository } from "./space-repository.ts";

// What guarded takes: methods that return a promise, and nothing else.
type Methods<T> = {
  readonly [K in keyof T]: (...args: never[]) => Promise<unknown>;
};

// The repository, each of whose methods fails as withoutValues tells.
function guarded<T extends Methods<T>>(repository: T): T {
  // Methods<T> holds what each entry is, which Object.entries cannot carry.
  const members: object = repository;
  const methods = Object.entries(members).map(([name, method]) => [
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

// The repositories of one database, which see each other's writes. now is
// what postgresPrototypeVersionRepository takes.
export function postgresStore(database: Database, now?: () => SQL) {
  return {
    spaces: guarded(postgresSpaceRepository(database)),
    access: guarded(postgresSpaceAccessRepository(database)),
    prototypes: guarded(postgresPrototypeRepository(database)),
    versions: guarded(postgresPrototypeVersionRepository(database, now)),
    sessions: guarded(postgresSessionRepository(database)),
    prototypeSessions: guarded(postgresPrototypeSessionRepository(database)),
    passes: guarded(postgresPassRepository(database)),
  };
}

// A pool whose connections, asked for by a transaction of Drizzle, fail as
// pgFailure tells: Drizzle lets that failure through as pg threw it. Tells
// report of a connection that breaks while it waits in the pool: left
// untold, that would stop the whole process.
export class Connections extends Pool {
  constructor(config: PoolConfig, report: (error: unknown) => void) {
    super(config);
    this.on("error", (error) => report(pgFailure(error)));
  }

  override connect(): Promise<PoolClient>;
  override connect(callback: Parameters<Pool["connect"]>[0]): void;
  override connect(callback?: Parameters<Pool["connect"]>[0]) {
    if (callback !== undefined) return super.connect(callback);
    return super.connect().catch((error: unknown) => {
      throw pgFailure(error);
    });
  }
}

// The repositories of the database at an address, which connects when it
// is first asked and gives up on a connection it does not get within
// patience milliseconds. Tells report of a connection that breaks while it
// waits to be used.
export function openPostgres(
  url: DatabaseUrl,
  patience: number,
  report: (error: unknown) => void,
) {
  const pool = new Connections(
    { connectionString: url, connectionTimeoutMillis: patience },
    report,
  );
  return {
    store: postgresStore(postgresDatabase(pool)),
    // Fails when the database does not answer a query. One that asks for
    // nothing still goes there and back: a connection kept from before is
    // no proof that the database is still there.
    async ask(): Promise<void> {
      await pool.query("").catch((error: unknown) => {
        throw pgFailure(error);
      });
    },
    close: () => pool.end(),
  };
}
