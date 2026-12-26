import { asc, eq, lte } from "drizzle-orm";
import type { PrototypeRepository } from "../../application/ports/driven.ts";
import {
  type Prototype,
  parsePrototypeId,
  parsePrototypeLabel,
} from "../../domain/prototype.ts";
import { parseSpaceSlug } from "../../domain/space.ts";
import { type Database, LOCK_THEN_READ } from "./database.ts";
import { stored } from "./row.ts";
import {
  deletedPrototypes,
  prototypeSessions,
  prototypes,
  prototypeVersions,
  prototypeViewers,
  spaces,
  versionFiles,
} from "./schema.ts";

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
        if (inserted.length === 0) {
          return { ok: false, error: "prototype-id-taken" };
        }
        // Read after the insert, which waits for a deletion of this id that
        // is under way: only a read that follows sees the row it wrote.
        const left = await transaction.$count(
          deletedPrototypes,
          eq(deletedPrototypes.id, prototype.id),
        );
        if (left > 0) {
          await transaction
            .delete(prototypes)
            .where(eq(prototypes.id, prototype.id));
          return { ok: false, error: "prototype-id-taken" };
        }
        return { ok: true, value: undefined };
      }, LOCK_THEN_READ);
    },
    delete(id, now) {
      return database.transaction(async (transaction) => {
        // The space first, as an update of its access does: the two would
        // otherwise wait for each other. Then the prototype, so that a
        // publication under way ends first and one that follows finds none.
        await transaction
          .select()
          .from(spaces)
          .where(
            eq(
              spaces.slug,
              transaction
                .select({ slug: prototypes.spaceSlug })
                .from(prototypes)
                .where(eq(prototypes.id, id)),
            ),
          )
          .for("no key update");
        const [held] = await transaction
          .select()
          .from(prototypes)
          .where(eq(prototypes.id, id))
          .for("update");
        if (held === undefined) return false;
        const deletedAt = now();
        await transaction
          .delete(versionFiles)
          .where(eq(versionFiles.prototypeId, id));
        await transaction
          .delete(prototypeVersions)
          .where(eq(prototypeVersions.prototypeId, id));
        await transaction
          .delete(prototypeViewers)
          .where(eq(prototypeViewers.prototypeId, id));
        await transaction
          .delete(prototypeSessions)
          .where(eq(prototypeSessions.prototypeId, id));
        await transaction.delete(prototypes).where(eq(prototypes.id, id));
        await transaction.insert(deletedPrototypes).values({ id, deletedAt });
        return true;
      }, LOCK_THEN_READ);
    },
    async sweep(deletedBy, remove) {
      // One transaction for each: what is done stays done when a later one
      // fails. The row is held meanwhile, and a sweep skips what another
      // holds.
      const next = () =>
        database.transaction(async (transaction) => {
          const [due] = await transaction
            .select()
            .from(deletedPrototypes)
            .where(lte(deletedPrototypes.deletedAt, deletedBy))
            .orderBy(
              asc(deletedPrototypes.deletedAt),
              asc(deletedPrototypes.id),
            )
            .limit(1)
            .for("update", { skipLocked: true });
          if (due === undefined) return false;
          await remove(stored(parsePrototypeId(due.id)));
          await transaction
            .delete(deletedPrototypes)
            .where(eq(deletedPrototypes.id, due.id));
          return true;
        }, LOCK_THEN_READ);
      let swept = 0;
      while (await next()) swept += 1;
      return swept;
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
