import { inArray } from "drizzle-orm";
import type { SpaceRepository } from "../../application/ports/driven.ts";
import { parseSpaceName, parseSpaceSlug } from "../../domain/space.ts";
import type { Database } from "./database.ts";
import { stored } from "./row.ts";
import { spaces } from "./schema.ts";

export function postgresSpaceRepository(database: Database): SpaceRepository {
  return {
    async insert(space, owner) {
      const inserted = await database
        .insert(spaces)
        .values({ ...space, ownerEmail: owner })
        .onConflictDoNothing()
        .returning({ slug: spaces.slug });
      return inserted.length === 0
        ? { ok: false, error: "slug-taken" }
        : { ok: true, value: undefined };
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
