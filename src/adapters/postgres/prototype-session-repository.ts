import { eq } from "drizzle-orm";
import type { PrototypeSessionRepository } from "../../application/ports/driven.ts";
import { parsePrototypeId } from "../../domain/prototype.ts";
import { parseSessionId } from "../../domain/session.ts";
import type { Database } from "./database.ts";
import { stored } from "./row.ts";
import { prototypeSessions } from "./schema.ts";

export function postgresPrototypeSessionRepository(
  database: Database,
): PrototypeSessionRepository {
  return {
    async insert(id, session) {
      await database.insert(prototypeSessions).values({ id, ...session });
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
