import { eq, lte } from "drizzle-orm";
import type { PassRepository } from "../../application/ports/driven.ts";
import { parsePassChallenge } from "../../domain/pass.ts";
import { parsePrototypeId } from "../../domain/prototype.ts";
import { parseSessionId } from "../../domain/session.ts";
import { type Database, LOCK_THEN_READ } from "./database.ts";
import { stored } from "./row.ts";
import { passes, sessions } from "./schema.ts";

export function postgresPassRepository(database: Database): PassRepository {
  return {
    insert(id, pass) {
      return database.transaction(async (transaction) => {
        // Holds the session it depends on in place until it is stored.
        const [held] = await transaction
          .select()
          .from(sessions)
          .where(eq(sessions.id, pass.sessionId))
          .for("key share");
        if (held === undefined)
          return { ok: false, error: "session-not-found" };
        await transaction.insert(passes).values({ id, ...pass });
        return { ok: true, value: undefined };
      }, LOCK_THEN_READ);
    },
    async take(id) {
      const [row] = await database
        .delete(passes)
        .where(eq(passes.id, id))
        .returning();
      return row === undefined
        ? undefined
        : {
            sessionId: stored(parseSessionId(row.sessionId)),
            prototypeId: stored(parsePrototypeId(row.prototypeId)),
            challenge: stored(parsePassChallenge(row.challenge)),
            issuedAt: row.issuedAt,
          };
    },
    async deleteIssuedBy(at) {
      await database.delete(passes).where(lte(passes.issuedAt, at));
    },
  };
}
