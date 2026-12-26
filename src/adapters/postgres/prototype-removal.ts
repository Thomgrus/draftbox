import { inArray } from "drizzle-orm";
import type { PrototypeId } from "../../domain/prototype.ts";
import type { Database } from "./database.ts";
import {
  deletedPrototypes,
  prototypeSessions,
  prototypes,
  prototypeVersions,
  prototypeViewers,
  versionFiles,
} from "./schema.ts";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

// Removes the prototypes with their versions, what shares them and the
// prototype sessions at their addresses, and writes down the instant
// their files were left to remove. The caller holds their rows.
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
    .delete(prototypeViewers)
    .where(inArray(prototypeViewers.prototypeId, held));
  await transaction
    .delete(prototypeSessions)
    .where(inArray(prototypeSessions.prototypeId, held));
  await transaction.delete(prototypes).where(inArray(prototypes.id, held));
  await transaction
    .insert(deletedPrototypes)
    .values(held.map((id) => ({ id, deletedAt })));
}
