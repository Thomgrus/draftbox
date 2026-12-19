import type { Pool } from "pg";
import type { SpaceRepository } from "../../application/ports/driven.ts";
import {
  parseSpaceName,
  parseSpaceSlug,
  type Space,
} from "../../domain/space.ts";
import { stored } from "./row.ts";
import {
  findSpacesBySlugs,
  type IFindSpacesBySlugsResult,
  insertSpace,
} from "./space.queries.ts";

function spaceOf(row: IFindSpacesBySlugsResult): Space {
  return {
    slug: stored(parseSpaceSlug(row.slug)),
    name: stored(parseSpaceName(row.name)),
    createdAt: row.created_at,
  };
}

export function postgresSpaceRepository(pool: Pool): SpaceRepository {
  return {
    async insert(space, owner) {
      const inserted = await insertSpace.run(
        {
          slug: space.slug,
          name: space.name,
          owner,
          createdAt: space.createdAt,
        },
        pool,
      );
      return inserted.length === 0
        ? { ok: false, error: "slug-taken" }
        : { ok: true, value: undefined };
    },
    async findBySlugs(slugs) {
      const found = await findSpacesBySlugs.run({ slugs: [...slugs] }, pool);
      return found.map(spaceOf);
    },
  };
}
