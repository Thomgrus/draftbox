import { asc, inArray, type SQL } from "drizzle-orm";
import type { PgSelect } from "drizzle-orm/pg-core";
import type { Database } from "./database.ts";
import { sessions } from "./schema.ts";

// A session takes what depends on it along when it is deleted, in the
// order of the sessions. What deletes many of those dependents on its own
// meets them in another order, and the two would wait for each other. So
// both hold the sessions in the order of their ids, and delete what
// depends on a session only once they hold it: the one that comes second
// waits at a session, before it holds anything of it that the other
// needs. Each does so in the statement that deletes, however many rows
// that is.

type Reader = Pick<Database, "select">;

// The ids of the sessions that a query lists, each held in place for the
// statement that deletes what depends on them.
export function sessionsHeld(reader: Reader, ids: PgSelect) {
  return reader
    .select({ id: sessions.id })
    .from(sessions)
    .where(inArray(sessions.id, ids))
    .orderBy(asc(sessions.id))
    .for("key share");
}

// The ids of the sessions that a condition tells, each held for the
// statement that deletes them.
export function sessionsToDelete(reader: Reader, condition: SQL) {
  return reader
    .select({ id: sessions.id })
    .from(sessions)
    .where(condition)
    .orderBy(asc(sessions.id))
    .for("update");
}
