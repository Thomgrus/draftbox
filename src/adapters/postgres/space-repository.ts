import { eq, inArray, sql } from "drizzle-orm";
import type { SpaceRepository } from "../../application/ports/driven.ts";
import { parseSpaceName, parseSpaceSlug } from "../../domain/space.ts";
import { type Database, LOCK_THEN_READ } from "./database.ts";
import { stored } from "./row.ts";
import { spaces } from "./schema.ts";

export function postgresSpaceRepository(database: Database): SpaceRepository {
  return {
    insert(space, owner, mayFound) {
      return database.transaction(async (transaction) => {
        // An owner has no row to lock, so the lock is on their e-mail.
        await transaction.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${owner}, 0))`,
        );
        const owned = await transaction.$count(
          spaces,
          eq(spaces.ownerEmail, owner),
        );
        if (!mayFound(owned)) return { ok: false, error: "too-many-spaces" };
        const inserted = await transaction
          .insert(spaces)
          .values({ ...space, ownerEmail: owner })
          .onConflictDoNothing()
          .returning({ slug: spaces.slug });
        return inserted.length === 0
          ? { ok: false, error: "slug-taken" }
          : { ok: true, value: undefined };
      }, LOCK_THEN_READ);
    },
    async rename(slug, name) {
      const renamed = await database
        .update(spaces)
        .set({ name })
        .where(eq(spaces.slug, slug))
        .returning({ slug: spaces.slug });
      return renamed.length > 0;
    },
    async findBySlugs(slugs) {
      const found = await database
        .select()
        .from(spaces)
        .where(inArray(spaces.slug, [...slugs]));
      return found.map((row) => ({
        slug: stored(parseSpaceSlug(row.slug)),
        name: stored(parseSpaceName(row.name)),
        createdAt: row.createdAt,
      }));
    },
  };
}
