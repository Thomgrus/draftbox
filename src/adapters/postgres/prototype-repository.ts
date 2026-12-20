import { eq } from "drizzle-orm";
import type { PrototypeRepository } from "../../application/ports/driven.ts";
import {
  type Prototype,
  parsePrototypeId,
  parsePrototypeLabel,
} from "../../domain/prototype.ts";
import { parseSpaceSlug } from "../../domain/space.ts";
import type { Database } from "./database.ts";
import { stored } from "./row.ts";
import { prototypes } from "./schema.ts";

function prototypeOf(row: typeof prototypes.$inferSelect): Prototype {
  return {
    id: stored(parsePrototypeId(row.id)),
    spaceId: stored(parseSpaceSlug(row.spaceSlug)),
    label: stored(parsePrototypeLabel(row.label)),
    createdAt: row.createdAt,
  };
}

export function postgresPrototypeRepository(
  database: Database,
): PrototypeRepository {
  return {
    async insert(prototype) {
      const inserted = await database
        .insert(prototypes)
        .values({ ...prototype, spaceSlug: prototype.spaceId })
        .onConflictDoNothing()
        .returning({ id: prototypes.id });
      return inserted.length === 0
        ? { ok: false, error: "prototype-id-taken" }
        : { ok: true, value: undefined };
    },
    async findById(id) {
      const [found] = await database
        .select()
        .from(prototypes)
        .where(eq(prototypes.id, id));
      return found === undefined ? undefined : prototypeOf(found);
    },
    async findBySpace(space) {
      const found = await database
        .select()
        .from(prototypes)
        .where(eq(prototypes.spaceSlug, space));
      return found.map(prototypeOf);
    },
  };
}
