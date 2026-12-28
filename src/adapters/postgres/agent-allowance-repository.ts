import { lte, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import type { AgentAllowanceRepository } from "../../application/ports/driven.ts";
import type { Database } from "./database.ts";
import { agentAllowances } from "./schema.ts";

// The one row that an insertion or an update always gives back.
const Counted = z.tuple([
  z.object({ spent: z.number(), left: z.coerce.number() }),
]);

// now is the instant the database reads on its clock, as it is written in
// a query: the same clock ends a window, whichever instance began it.
export function postgresAgentAllowanceRepository(
  database: Database,
  now: () => SQL = () => sql`now()`,
): AgentAllowanceRepository {
  const { person, clientId, spent, endsAt } = agentAllowances;
  return {
    async spend(agent, cost, lasts) {
      const over = sql`${endsAt} <= ${now()}`;
      const left = sql`extract(epoch from ${endsAt} - ${now()}) * 1000`;
      const rows = await database
        .insert(agentAllowances)
        .values({
          person: agent.person,
          clientId: agent.client,
          spent: cost,
          endsAt: sql`${now()} + make_interval(secs => ${lasts / 1000})`,
        })
        .onConflictDoUpdate({
          target: [person, clientId],
          set: {
            spent: sql`excluded.spent + CASE WHEN ${over} THEN 0 ELSE ${spent} END`,
            endsAt: sql`CASE WHEN ${over} THEN excluded.ends_at ELSE ${endsAt} END`,
          },
        })
        .returning({ spent, left });
      const [counted] = Counted.parse(rows);
      return counted;
    },
    async deleteOver() {
      await database.delete(agentAllowances).where(lte(endsAt, now()));
    },
  };
}
