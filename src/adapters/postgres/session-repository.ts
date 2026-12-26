import { and, eq, inArray, lte, sql } from "drizzle-orm";
import type { SessionRepository } from "../../application/ports/driven.ts";
import { parseEmail } from "../../domain/email.ts";
import type { Database } from "./database.ts";
import { stored } from "./row.ts";
import { sessions } from "./schema.ts";
import { sessionsToDelete } from "./session-locks.ts";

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
    async deleteDead(since) {
      // One condition, whatever it is joined to.
      const dead = sql`(${lte(sessions.openedAt, since.openedAt)}
        or ${lte(sessions.lastSeenAt, since.lastSeenAt)})`;
      await database
        .delete(sessions)
        .where(inArray(sessions.id, sessionsToDelete(database, dead)));
    },
  };
}
