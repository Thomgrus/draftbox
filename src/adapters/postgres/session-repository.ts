import { and, eq, inArray, lte, or } from "drizzle-orm";
import type { SessionRepository } from "../../application/ports/driven.ts";
import { parseEmail } from "../../domain/email.ts";
import { type Database, LOCK_THEN_READ } from "./database.ts";
import { stored } from "./row.ts";
import { sessions } from "./schema.ts";
import { holdSessionsToDelete } from "./session-locks.ts";

export function postgresSessionRepository(
  database: Database,
): SessionRepository {
  return {
    async insert(id, session) {
      await database.insert(sessions).values({ id, ...session });
    },
    async find(id) {
      const [row] = await database
        .select()
        .from(sessions)
        .where(eq(sessions.id, id));
      return row === undefined
        ? undefined
        : {
            email: stored(parseEmail(row.email)),
            openedAt: row.openedAt,
            lastSeenAt: row.lastSeenAt,
          };
    },
    async noteSeen(id, at, staleSince) {
      await database
        .update(sessions)
        .set({ lastSeenAt: at })
        .where(and(eq(sessions.id, id), lte(sessions.lastSeenAt, staleSince)));
    },
    async delete(id) {
      await database.delete(sessions).where(eq(sessions.id, id));
    },
    deleteDead(since) {
      return database.transaction(async (transaction) => {
        const dead = await holdSessionsToDelete(
          transaction,
          or(
            lte(sessions.openedAt, since.openedAt),
            lte(sessions.lastSeenAt, since.lastSeenAt),
          ),
        );
        // A list of none is no list for the database.
        if (dead.length === 0) return;
        await transaction.delete(sessions).where(inArray(sessions.id, dead));
      }, LOCK_THEN_READ);
    },
  };
}
