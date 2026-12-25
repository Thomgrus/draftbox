import { eq } from "drizzle-orm";
import type { PrototypeSessionRepository } from "../../application/ports/driven.ts";
import { parsePrototypeId } from "../../domain/prototype.ts";
import { parseSessionId } from "../../domain/session.ts";
import { type Database, LOCK_THEN_READ } from "./database.ts";
import { stored } from "./row.ts";
import { prototypeSessions, prototypes, sessions } from "./schema.ts";

export function postgresPrototypeSessionRepository(
  database: Database,
): PrototypeSessionRepository {
  return {
    insert(id, session) {
      return database.transaction(async (transaction) => {
        // Holds the session it depends on in place until it is stored.
        const [held] = await transaction
          .select()
          .from(sessions)
          .where(eq(sessions.id, session.sessionId))
          .for("key share");
        if (held === undefined)
          return { ok: false, error: "session-not-found" };
        // And its prototype: a deletion under way ends first.
        const [visited] = await transaction
          .select()
          .from(prototypes)
          .where(eq(prototypes.id, session.prototypeId))
          .for("key share");
        if (visited === undefined) {
          return { ok: false, error: "prototype-not-found" };
        }
        await transaction
          .insert(prototypeSessions)
          .values({ id, ...session })
          .onConflictDoUpdate({
            target: [
              prototypeSessions.sessionId,
              prototypeSessions.prototypeId,
            ],
            set: { id },
          });
        return { ok: true, value: undefined };
      }, LOCK_THEN_READ);
    },
    async find(id) {
      const [row] = await database
        .select()
        .from(prototypeSessions)
        .where(eq(prototypeSessions.id, id));
      return row === undefined
        ? undefined
        : {
            sessionId: stored(parseSessionId(row.sessionId)),
            prototypeId: stored(parsePrototypeId(row.prototypeId)),
          };
    },
  };
}
