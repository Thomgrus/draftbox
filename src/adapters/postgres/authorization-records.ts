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

// now is the instant the database reads on its clock, as it is written in
// a query: the same clock ends a row, whichever instance stored it.
export function postgresAuthorizationRecords(
  database: Database,
  now: () => SQL = () => sql`now()`,
): AuthorizationRecords {
  return {
    async deleteExpired() {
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
      await database
        .delete(authorizationTokens)
        .where(and(expired, inArray(authorizationTokens.grantId, held)));
      const ended = database
        .select({ id: authorizationGrants.id })
        .from(authorizationGrants)
        .where(lte(authorizationGrants.expiresAt, now()))
        .orderBy(asc(authorizationGrants.id))
        .for("update");
      await database
        .delete(authorizationGrants)
        .where(inArray(authorizationGrants.id, ended));
      await database
        .delete(authorizationSessions)
        .where(lte(authorizationSessions.expiresAt, now()));
    },
  };
}
