import { asc, inArray, type SQL } from "drizzle-orm";
import type { PgSelect } from "drizzle-orm/pg-core";
import type { Transaction } from "./database.ts";
import { sessions } from "./schema.ts";

// A session takes what depends on it along when it is deleted, in the
// order of the sessions. What deletes many of those dependents on its own
// meets them in another order, and the two would wait for each other. So
// both hold the sessions first, in the order of their ids: the one that
// comes second waits there, before it holds anything the other needs.

// Holds in place the sessions whose ids a query lists, for a transaction
// that deletes what depends on them.
export async function holdSessions(
  transaction: Transaction,
  ids: PgSelect,
): Promise<void> {
  await transaction
    .select({ id: sessions.id })
    .from(sessions)
    .where(inArray(sessions.id, ids))
    .orderBy(asc(sessions.id))
    .for("key share");
}

// Holds the sessions a condition tells, for a transaction that deletes
// them, and gives their ids.
export async function holdSessionsToDelete(
  transaction: Transaction,
  condition: SQL | undefined,
): Promise<string[]> {
  const held = await transaction
    .select({ id: sessions.id })
    .from(sessions)
    .where(condition)
    .orderBy(asc(sessions.id))
    .for("update");
  return held.map(({ id }) => id);
}
