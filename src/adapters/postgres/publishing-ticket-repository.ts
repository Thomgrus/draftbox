import { and, eq, gt, inArray, lte, type SQL, sql } from "drizzle-orm";
import type { PublishingTicketRepository } from "../../application/ports/driven.ts";
import { parseClientId, parseGrantId } from "../../domain/agent.ts";
import { parseEmail } from "../../domain/email.ts";
import { parsePrototypeId } from "../../domain/prototype.ts";
import { scopesOf } from "./agent-grant-repository.ts";
import { type Database, LOCK_THEN_READ } from "./database.ts";
import { stored } from "./row.ts";
import {
  authorizationGrants,
  prototypes,
  publishingTickets,
} from "./schema.ts";

// now is the instant the database reads on its clock, as it is written in
// a query: the same clock ends a row, whichever instance stored it.
export function postgresPublishingTicketRepository(
  database: Database,
  now: () => SQL = () => sql`now()`,
): PublishingTicketRepository {
  return {
    insert(id, { grant, prototypeId }, lasts) {
      return database.transaction(async (transaction) => {
        const ends = sql`least(${authorizationGrants.expiresAt},
          ${now()} + make_interval(secs => ${lasts / 1000}))`;
        // Holds what the ticket depends on in place until it is stored.
        const [held] = await transaction
          .select({ endsAt: ends.mapWith(authorizationGrants.expiresAt) })
          .from(authorizationGrants)
          .where(eq(authorizationGrants.id, grant))
          .for("key share");
        if (held === undefined) return { ok: false, error: "grant-not-found" };
        const [published] = await transaction
          .select()
          .from(prototypes)
          .where(eq(prototypes.id, prototypeId))
          .for("key share");
        if (published === undefined) {
          return { ok: false, error: "prototype-not-found" };
        }
        await transaction
          .insert(publishingTickets)
          .values({ id, grantId: grant, prototypeId, expiresAt: held.endsAt });
        return { ok: true, value: held.endsAt };
      }, LOCK_THEN_READ);
    },
    async find(id) {
      const [row] = await database
        .select({
          prototypeId: publishingTickets.prototypeId,
          grant: authorizationGrants.id,
          person: authorizationGrants.accountId,
          client: authorizationGrants.clientId,
          payload: authorizationGrants.payload,
        })
        .from(publishingTickets)
        .innerJoin(
          authorizationGrants,
          eq(authorizationGrants.id, publishingTickets.grantId),
        )
        .where(
          and(
            eq(publishingTickets.id, id),
            gt(publishingTickets.expiresAt, now()),
          ),
        );
      return (
        row && {
          agent: {
            person: stored(parseEmail(row.person)),
            client: stored(parseClientId(row.client)),
            grant: stored(parseGrantId(row.grant)),
            scopes: scopesOf(row.payload),
          },
          prototypeId: stored(parsePrototypeId(row.prototypeId)),
        }
      );
    },
    async deleteExpired() {
      // One that something else holds is being deleted with its grant or
      // its prototype: waiting for it, with others held, could have the two
      // wait for each other.
      const free = database
        .select({ id: publishingTickets.id })
        .from(publishingTickets)
        .where(lte(publishingTickets.expiresAt, now()))
        .for("update", { skipLocked: true });
      await database
        .delete(publishingTickets)
        .where(inArray(publishingTickets.id, free));
    },
  };
}
