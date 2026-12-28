import { asc, inArray, type SQL } from "drizzle-orm";
import type { Database } from "./database.ts";
import { authorizationGrants } from "./schema.ts";

// Deletes the grants that a condition tells, each with its codes and
// tokens, which go with it. It holds the grants first, in the order of
// their ids: two that delete some of the same would otherwise wait for
// each other.
export async function removeGrants(
  database: Database,
  condition: SQL | undefined,
): Promise<void> {
  const held = database
    .select({ id: authorizationGrants.id })
    .from(authorizationGrants)
    .where(condition)
    .orderBy(asc(authorizationGrants.id))
    .for("update");
  await database
    .delete(authorizationGrants)
    .where(inArray(authorizationGrants.id, held));
}
