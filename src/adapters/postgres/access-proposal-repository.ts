import { and, eq, gt, inArray, lte, type SQL, sql } from "drizzle-orm";
import type { AccessProposalRepository } from "../../application/ports/driven.ts";
import { parseClientId } from "../../domain/agent.ts";
import { parseEmail } from "../../domain/email.ts";
import { parsePrototypeId } from "../../domain/prototype.ts";
import { clientNameIn } from "./agent-grant-repository.ts";
import { type Database, LOCK_THEN_READ } from "./database.ts";
import { stored } from "./row.ts";
import { accessProposals, authorizationGrants, prototypes } from "./schema.ts";

// now is the instant the database reads on its clock, as it is written in
// a query: the same clock ends a row, whichever instance stored it.
export function postgresAccessProposalRepository(
  database: Database,
  now: () => SQL = () => sql`now()`,
): AccessProposalRepository {
  const live = () => gt(accessProposals.expiresAt, now());
  const milliseconds = (span: SQL) =>
    sql`extract(epoch from ${span}) * 1000`.mapWith(Number);
  return {
    insert(id, { grant, prototypeId, email }, lasts, most) {
      return database.transaction(async (transaction) => {
        const ends = sql`least(${authorizationGrants.expiresAt},
          ${now()} + make_interval(secs => ${lasts / 1000}))`;
        // Holds what the proposal depends on in place until it is stored,
        // and has another one under that grant wait to be counted. A
        // prototype being deleted waits for no grant held so.
        const [held] = await transaction
          .select({ endsAt: ends.mapWith(authorizationGrants.expiresAt) })
          .from(authorizationGrants)
          .where(eq(authorizationGrants.id, grant))
          .for("no key update");
        if (held === undefined) return { ok: false, error: "grant-not-found" };
        const [shared] = await transaction
          .select({ id: prototypes.id })
          .from(prototypes)
          .where(eq(prototypes.id, prototypeId))
          .for("key share");
        if (shared === undefined) {
          return { ok: false, error: "prototype-not-found" };
        }
        const waiting = await transaction.$count(
          accessProposals,
          and(eq(accessProposals.grantId, grant), live()),
        );
        if (waiting >= most) {
          return { ok: false, error: "too-many-proposals" };
        }
        await transaction.insert(accessProposals).values({
          id,
          grantId: grant,
          prototypeId,
          email,
          proposedAt: now(),
          expiresAt: held.endsAt,
        });
        return { ok: true, value: held.endsAt };
      }, LOCK_THEN_READ);
    },
    async find(id, person) {
      const [row] = await database
        .select({
          prototypeId: accessProposals.prototypeId,
          email: accessProposals.email,
          client: authorizationGrants.clientId,
          payload: authorizationGrants.payload,
          ago: milliseconds(sql`${now()} - ${accessProposals.proposedAt}`),
          left: milliseconds(sql`${accessProposals.expiresAt} - ${now()}`),
        })
        .from(accessProposals)
        .innerJoin(
          authorizationGrants,
          eq(authorizationGrants.id, accessProposals.grantId),
        )
        .where(
          and(
            eq(accessProposals.id, id),
            live(),
            eq(authorizationGrants.accountId, person),
          ),
        );
      return (
        row && {
          prototypeId: stored(parsePrototypeId(row.prototypeId)),
          email: stored(parseEmail(row.email)),
          client: stored(parseClientId(row.client)),
          name: clientNameIn(row.payload),
          ago: row.ago,
          left: row.left,
        }
      );
    },
    async take(id, person) {
      const theirs = database
        .select({ id: authorizationGrants.id })
        .from(authorizationGrants)
        .where(eq(authorizationGrants.accountId, person));
      const [row] = await database
        .delete(accessProposals)
        .where(
          and(
            eq(accessProposals.id, id),
            live(),
            inArray(accessProposals.grantId, theirs),
          ),
        )
        .returning({
          prototypeId: accessProposals.prototypeId,
          email: accessProposals.email,
        });
      return (
        row && {
          prototypeId: stored(parsePrototypeId(row.prototypeId)),
          email: stored(parseEmail(row.email)),
        }
      );
    },
    async deleteExpired() {
      // One that something else holds is being answered, or deleted with its
      // grant or its prototype: waiting for it, with others held, could have
      // the two wait for each other.
      const free = database
        .select({ id: accessProposals.id })
        .from(accessProposals)
        .where(lte(accessProposals.expiresAt, now()))
        .for("update", { skipLocked: true });
      await database
        .delete(accessProposals)
        .where(inArray(accessProposals.id, free));
    },
  };
}
