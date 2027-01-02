import type { SQL } from "drizzle-orm";
import { Pool, type PoolClient, type PoolConfig } from "pg";
import { postgresAccessProposalRepository } from "./access-proposal-repository.ts";
import { postgresAgentAllowanceRepository } from "./agent-allowance-repository.ts";
import { postgresAgentGrantRepository } from "./agent-grant-repository.ts";
import {
  postgresAuthorizationAdapter,
  WITHOUT_UNSTORED_KINDS,
} from "./authorization-adapter.ts";
import { postgresAuthorizationRecords } from "./authorization-records.ts";
import { type Database, postgresDatabase } from "./database.ts";
import { guarded, pgFailure } from "./failure.ts";
import { postgresPassRepository } from "./pass-repository.ts";
import { postgresPreviewRepository } from "./preview-repository.ts";
import { postgresPrototypeRepository } from "./prototype-repository.ts";
import { postgresPrototypeSessionRepository } from "./prototype-session-repository.ts";
import { postgresPrototypeVersionRepository } from "./prototype-version-repository.ts";
import { postgresPublishingTicketRepository } from "./publishing-ticket-repository.ts";
import { postgresSessionRepository } from "./session-repository.ts";
import type { DatabaseUrl } from "./settings.ts";
import { postgresSpaceAccessRepository } from "./space-access-repository.ts";
import { postgresSpaceRepository } from "./space-repository.ts";

// The repositories of one database, which see each other's writes. now is
// what those that compare an instant with the clock of the database take.
export function postgresStore(database: Database, now?: () => SQL) {
  return {
    spaces: guarded(postgresSpaceRepository(database)),
    access: guarded(postgresSpaceAccessRepository(database)),
    prototypes: guarded(postgresPrototypeRepository(database)),
    versions: guarded(postgresPrototypeVersionRepository(database, now)),
    previews: guarded(postgresPreviewRepository(database)),
    sessions: guarded(postgresSessionRepository(database)),
    prototypeSessions: guarded(postgresPrototypeSessionRepository(database)),
    passes: guarded(postgresPassRepository(database)),
    authorization: guarded(postgresAuthorizationRecords(database, now)),
    agentGrants: guarded(postgresAgentGrantRepository(database, now)),
    publishingTickets: guarded(
      postgresPublishingTicketRepository(database, now),
    ),
    accessProposals: guarded(postgresAccessProposalRepository(database, now)),
    agentAllowances: guarded(postgresAgentAllowanceRepository(database, now)),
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
  const database = postgresDatabase(pool);
  return {
    store: postgresStore(database),
    // What oidc-provider stores, by the kind of each thing, and what it is
    // to leave out for this to hold all it stores: its adapter and
    // features options.
    authorization: {
      storage: postgresAuthorizationAdapter(database),
      features: WITHOUT_UNSTORED_KINDS,
    },
    // Fails when the database does not answer a query. One that asks for
    // nothing still goes there and back: a connection kept from before is
    // no proof that the database is still there.
    async ask(): Promise<void> {
      await pool.query("").catch((error: unknown) => {
        throw pgFailure(error);
      });
    },
    // Does the work while nobody else does any under the same lock, a number
    // that the callers agree on. undefined, and nothing done, when somebody
    // is at it. The lock goes with a connection of its own: should that one
    // break meanwhile, report is told, and the work goes on.
    async alone<T>(lock: number, work: () => Promise<T>) {
      const client = await pool.connect();
      // The pool hears of a break only once the connection is back in it.
      client.on("error", (error) => report(pgFailure(error)));
      try {
        const { rows } = await client
          .query("SELECT WHERE pg_try_advisory_lock($1)", [lock])
          .catch((error: unknown) => {
            throw pgFailure(error);
          });
        return rows.length > 0 ? await work() : undefined;
      } finally {
        client.release(true);
      }
    },
    close: () => pool.end(),
  };
}
