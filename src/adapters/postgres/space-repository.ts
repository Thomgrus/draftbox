import { asc, eq, inArray, sql } from "drizzle-orm";
import type { SpaceRepository } from "../../application/ports/driven.ts";
import { parsePrototypeId } from "../../domain/prototype.ts";
import { parseSpaceName, parseSpaceSlug } from "../../domain/space.ts";
import { type Database, LOCK_THEN_READ } from "./database.ts";
import { removePrototypes } from "./prototype-removal.ts";
import { stored } from "./row.ts";
import { prototypes, spaces, spaceViewers } from "./schema.ts";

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
    delete(slug, now) {
      return database.transaction(async (transaction) => {
        // The space first, as everything that changes what it holds does,
        // and for itself: what adds to it waits, then finds none. Then its
        // prototypes, in one order, so that a publication under way ends
        // first.
        const [held] = await transaction
          .select()
          .from(spaces)
          .where(eq(spaces.slug, slug))
          .for("update");
        if (held === undefined) return false;
        const ids = await transaction
          .select({ id: prototypes.id })
          .from(prototypes)
          .where(eq(prototypes.spaceSlug, slug))
          .orderBy(asc(prototypes.id))
          .for("update");
        await removePrototypes(
          transaction,
          ids.map(({ id }) => stored(parsePrototypeId(id))),
          now(),
        );
        await transaction
          .delete(spaceViewers)
          .where(eq(spaceViewers.spaceSlug, slug));
        await transaction.delete(spaces).where(eq(spaces.slug, slug));
        return true;
      }, LOCK_THEN_READ);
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
