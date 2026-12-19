import type { Pool } from "pg";
import type { SpaceRepository } from "../../application/ports/driven.ts";
import {
  parseSpaceName,
  parseSpaceSlug,
  type Space,
} from "../../domain/space.ts";
import { date, type Row, rows, stored, text } from "./row.ts";

function spaceOf(row: Row): Space {
  return {
    slug: stored(parseSpaceSlug(text(row, "slug"))),
    name: stored(parseSpaceName(text(row, "name"))),
    createdAt: date(row, "created_at"),
  };
}

export function postgresSpaceRepository(pool: Pool): SpaceRepository {
  return {
    async insert(space, owner) {
      const inserted = await rows(
        pool,
        `INSERT INTO spaces (slug, name, owner_email, created_at)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (slug) DO NOTHING
         RETURNING slug`,
        [space.slug, space.name, owner, space.createdAt],
      );
      return inserted.length === 0
        ? { ok: false, error: "slug-taken" }
        : { ok: true, value: undefined };
    },
    async findBySlugs(slugs) {
      const found = await rows(
        pool,
        `SELECT slug, name, created_at FROM spaces
         WHERE slug = ANY ($1::text[])`,
        [slugs],
      );
      return found.map(spaceOf);
    },
  };
}
