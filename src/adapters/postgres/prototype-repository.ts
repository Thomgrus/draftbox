import { and, asc, eq, isNotNull, isNull, lte, notInArray } from "drizzle-orm";
import type { PrototypeRepository } from "../../application/ports/driven.ts";
import {
  type Prototype,
  parsePrototypeId,
  parseStoredPrototypeLabel,
} from "../../domain/prototype.ts";
import { parseSpaceSlug } from "../../domain/space.ts";
import { type Database, LOCK_THEN_READ } from "./database.ts";
import { removePrototypes } from "./prototype-removal.ts";
import { stored } from "./row.ts";
import { deletedPrototypes, prototypes, spaces } from "./schema.ts";

function prototypeOf(row: typeof prototypes.$inferSelect): Prototype {
  return {
    id: stored(parsePrototypeId(row.id)),
    spaceId: stored(parseSpaceSlug(row.spaceSlug)),
    label: stored(parseStoredPrototypeLabel(row.label)),
    createdAt: row.createdAt,
    openTo:
      row.publicSince === null
        ? { kind: "invited" }
        : { kind: "anyone", since: row.publicSince },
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
        const [space] = await transaction
          .select()
          .from(spaces)
          .where(eq(spaces.slug, prototype.spaceId))
          .for("no key update");
        if (space === undefined) return { ok: false, error: "space-not-found" };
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
        await removePrototypes(transaction, [id], now());
        return true;
      }, LOCK_THEN_READ);
    },
    async open(id, owner, openTo) {
      const opened = await database
        .update(prototypes)
        .set({ publicSince: openTo.kind === "anyone" ? openTo.since : null })
        .from(spaces)
        .where(
          and(
            eq(prototypes.id, id),
            eq(spaces.slug, prototypes.spaceSlug),
            eq(spaces.ownerEmail, owner),
            (openTo.kind === "anyone" ? isNull : isNotNull)(
              prototypes.publicSince,
            ),
          ),
        )
        .returning({ id: prototypes.id });
      return opened.length > 0;
    },
    async sweep(deletedBy, remove) {
      // One transaction for each: what is done stays done when a later one
      // fails. The row is held meanwhile, and a sweep skips what another
      // holds.
      const next = (failed: readonly string[]) =>
        database.transaction(async (transaction) => {
          const [due] = await transaction
            .select()
            .from(deletedPrototypes)
            .where(
              and(
                lte(deletedPrototypes.deletedAt, deletedBy),
                notInArray(deletedPrototypes.id, [...failed]),
              ),
            )
            .orderBy(
              asc(deletedPrototypes.deletedAt),
              asc(deletedPrototypes.id),
            )
            .limit(1)
            .for("update", { skipLocked: true });
          if (due === undefined) return undefined;
          try {
            await remove(stored(parsePrototypeId(due.id)));
          } catch (failure) {
            return { id: due.id, failure };
          }
          await transaction
            .delete(deletedPrototypes)
            .where(eq(deletedPrototypes.id, due.id));
          return "swept";
        }, LOCK_THEN_READ);
      let swept = 0;
      const failed: { id: string; failure: unknown }[] = [];
      for (;;) {
        const done = await next(failed.map(({ id }) => id));
        if (done === undefined) {
          return { swept, failures: failed.map(({ failure }) => failure) };
        }
        if (done === "swept") swept += 1;
        else failed.push(done);
      }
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
