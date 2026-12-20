import { eq } from "drizzle-orm";
import type { PrototypeRepository } from "../../application/ports/driven.ts";
import {
  type Prototype,
  parsePrototypeId,
  parsePrototypeLabel,
} from "../../domain/prototype.ts";
import { parseSpaceSlug } from "../../domain/space.ts";
import { type Database, LOCK_THEN_READ } from "./database.ts";
import { stored } from "./row.ts";
import { prototypes, spaces } from "./schema.ts";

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
    insert(prototype, mayAdd) {
      return database.transaction(async (transaction) => {
        // The count is of rows that inserts add, which no lock on them can
        // hold still: the lock is on the space they go into.
        await transaction
          .select()
          .from(spaces)
          .where(eq(spaces.slug, prototype.spaceId))
          .for("no key update");
        const held = await transaction.$count(
          prototypes,
          eq(prototypes.spaceSlug, prototype.spaceId),
        );
        if (!mayAdd(held)) return { ok: false, error: "too-many-prototypes" };
        const inserted = await transaction
          .insert(prototypes)
          .values({ ...prototype, spaceSlug: prototype.spaceId })
          .onConflictDoNothing()
          .returning({ id: prototypes.id });
        return inserted.length === 0
          ? { ok: false, error: "prototype-id-taken" }
          : { ok: true, value: undefined };
      }, LOCK_THEN_READ);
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
