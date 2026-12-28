import { and, asc, inArray } from "drizzle-orm";
import type { PrototypeId } from "../../domain/prototype.ts";
import type { Transaction } from "./database.ts";
import {
  authorizationGrants,
  deletedPrototypes,
  looseContents,
  prototypeSessions,
  prototypes,
  prototypeVersions,
  prototypeViewers,
  publishingTickets,
  versionFiles,
} from "./schema.ts";
import { sessionsHeld } from "./session-locks.ts";

// Removes the prototypes with their versions, the contents written down
// for the sweep, what shares them, the prototype sessions at their
// addresses and the tickets to publish them, and writes down the instant
// their files were left to remove.
// The caller holds their rows.
export async function removePrototypes(
  transaction: Transaction,
  ids: readonly PrototypeId[],
  deletedAt: Date,
): Promise<void> {
  // A list of none is no list for the database.
  if (ids.length === 0) return;
  const held = [...ids];
  await transaction
    .delete(versionFiles)
    .where(inArray(versionFiles.prototypeId, held));
  await transaction
    .delete(prototypeVersions)
    .where(inArray(prototypeVersions.prototypeId, held));
  await transaction
    .delete(looseContents)
    .where(inArray(looseContents.prototypeId, held));
  await transaction
    .delete(prototypeViewers)
    .where(inArray(prototypeViewers.prototypeId, held));
  const visited = inArray(prototypeSessions.prototypeId, held);
  const visitors = transaction
    .select({ id: prototypeSessions.sessionId })
    .from(prototypeSessions)
    .where(visited)
    .$dynamic();
  await transaction
    .delete(prototypeSessions)
    .where(
      and(
        visited,
        inArray(
          prototypeSessions.sessionId,
          sessionsHeld(transaction, visitors),
        ),
      ),
    );
  // A grant takes its tickets along when it is deleted, in an order of its
  // own: the two would wait for each other, unless the one that comes
  // second waits at a grant before it holds a ticket.
  const ticketed = inArray(publishingTickets.prototypeId, held);
  const holders = transaction
    .select({ id: publishingTickets.grantId })
    .from(publishingTickets)
    .where(ticketed);
  const grants = transaction
    .select({ id: authorizationGrants.id })
    .from(authorizationGrants)
    .where(inArray(authorizationGrants.id, holders))
    .orderBy(asc(authorizationGrants.id))
    .for("key share");
  await transaction
    .delete(publishingTickets)
    .where(and(ticketed, inArray(publishingTickets.grantId, grants)));
  await transaction.delete(prototypes).where(inArray(prototypes.id, held));
  await transaction
    .insert(deletedPrototypes)
    .values(held.map((id) => ({ id, deletedAt })));
}
