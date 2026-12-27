import { and, asc, inArray, lte, type SQL, sql } from "drizzle-orm";
import type { AuthorizationRecords } from "../../application/ports/driven.ts";
import type { Database } from "./database.ts";
import {
  authorizationGrants,
  authorizationSessions,
  authorizationTokens,
} from "./schema.ts";

// A grant takes its codes and tokens along when it is deleted. What deletes
// many of those on its own meets them in another order, and the two would
// wait for each other. So it holds their grants first, in the order of
// their ids, as what deletes many grants does: the one that comes second
// waits at a grant, before it holds anything the other needs.
//
// Two sweeps at once hold the same grants together, and would then meet
// at the rows they both delete. So a sweep leaves a row that another
// statement holds to that statement, which is deleting it, or to the next
// sweep.

// now is the instant the database reads on its clock, as it is written in
// a query: the same clock ends a row, whichever instance stored it.
export function postgresAuthorizationRecords(
  database: Database,
  now: () => SQL = () => sql`now()`,
): AuthorizationRecords {
  return {
    async deleteExpired() {
      const tokens = authorizationTokens;
      const sessions = authorizationSessions;
      const expired = lte(authorizationTokens.expiresAt, now());
      const holders = database
        .select({ id: authorizationTokens.grantId })
        .from(authorizationTokens)
        .where(expired);
      const held = database
        .select({ id: authorizationGrants.id })
        .from(authorizationGrants)
        .where(inArray(authorizationGrants.id, holders))
        .orderBy(asc(authorizationGrants.id))
        .for("key share");
      const free = database
        .select({ kind: authorizationTokens.kind, id: authorizationTokens.id })
        .from(authorizationTokens)
        .where(and(expired, inArray(authorizationTokens.grantId, held)))
        .for("update", { skipLocked: true });
      await database
        .delete(authorizationTokens)
        .where(sql`(${tokens.kind}, ${tokens.id}) in ${free}`);
      const ended = database
        .select({ id: authorizationGrants.id })
        .from(authorizationGrants)
        .where(lte(authorizationGrants.expiresAt, now()))
        .orderBy(asc(authorizationGrants.id))
        .for("update");
      await database
        .delete(authorizationGrants)
        .where(inArray(authorizationGrants.id, ended));
      const over = database
        .select({
          kind: authorizationSessions.kind,
          id: authorizationSessions.id,
        })
        .from(authorizationSessions)
        .where(lte(authorizationSessions.expiresAt, now()))
        .for("update", { skipLocked: true });
      await database
        .delete(authorizationSessions)
        .where(sql`(${sessions.kind}, ${sessions.id}) in ${over}`);
    },
  };
}
