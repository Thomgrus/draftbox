import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  inArray,
  lte,
  sql,
  sum,
} from "drizzle-orm";
import type { PrototypeVersionRepository } from "../../application/ports/driven.ts";
import { type PrototypeId, parsePrototypeId } from "../../domain/prototype.ts";
import {
  manifestOf,
  type PrototypeVersion,
  parseContentHash,
} from "../../domain/version.ts";
import { type Database, LOCK_THEN_READ, type Transaction } from "./database.ts";
import { stored } from "./row.ts";
import {
  looseContents,
  prototypes,
  prototypeVersions,
  versionFiles,
} from "./schema.ts";

// Either the database or a transaction of it.
type Reader = Pick<Database, "query">;

async function latestOf(
  reader: Reader,
  prototypeId: PrototypeId,
): Promise<PrototypeVersion | undefined> {
  // One statement, so that a version is read with all of its files.
  const latest = await reader.query.prototypeVersions.findFirst({
    where: eq(prototypeVersions.prototypeId, prototypeId),
    orderBy: desc(prototypeVersions.number),
    with: { files: true },
  });
  if (latest === undefined) return undefined;
  return {
    prototypeId,
    number: latest.number,
    createdAt: latest.createdAt,
    files: stored(manifestOf(latest.files)),
  };
}

// Holds the prototype until the transaction ends, against the other
// publications, claims and sweeps of its contents, which wait or pass, and
// against its deletion. False when no prototype has this id.
async function hold(
  transaction: Transaction,
  prototypeId: PrototypeId,
): Promise<boolean> {
  const held = await transaction
    .select()
    .from(prototypes)
    .where(eq(prototypes.id, prototypeId))
    .for("no key update");
  return held.length > 0;
}

// A content that is already written down for the sweep keeps the later
// of its two instants.
const LATEST = {
  target: [looseContents.prototypeId, looseContents.hash],
  set: {
    since: sql`greatest(${looseContents.since}, excluded.${sql.identifier(looseContents.since.name)})`,
  },
};

// How many contents of a prototype one transaction of a sweep looks at.
const AT_ONCE = 500;

export function postgresPrototypeVersionRepository(
  database: Database,
): PrototypeVersionRepository {
  return {
    latest: (prototypeId) => latestOf(database, prototypeId),
    recent: (prototypeId, most) =>
      database
        .select({
          number: prototypeVersions.number,
          createdAt: prototypeVersions.createdAt,
          files: count(),
          size: sum(versionFiles.size).mapWith(Number),
        })
        .from(prototypeVersions)
        // A version has files: at least its entry page.
        .innerJoin(
          versionFiles,
          and(
            eq(versionFiles.prototypeId, prototypeVersions.prototypeId),
            eq(versionFiles.number, prototypeVersions.number),
          ),
        )
        .where(eq(prototypeVersions.prototypeId, prototypeId))
        .groupBy(prototypeVersions.prototypeId, prototypeVersions.number)
        .orderBy(desc(prototypeVersions.number))
        .limit(most),
    claim: (prototypeId, hashes, from) =>
      database.transaction(async (transaction) => {
        if (!(await hold(transaction, prototypeId))) return false;
        // A list of none is no list for the database.
        if (hashes.length > 0) {
          // Each once: the database changes no row twice in a statement.
          const named = [...new Set(hashes)];
          await transaction
            .insert(looseContents)
            .values(named.map((hash) => ({ prototypeId, hash, since: from })))
            .onConflictDoUpdate(LATEST);
        }
        return true;
      }, LOCK_THEN_READ),
    publish: (prototypeId, next, held, keep) =>
      database.transaction(async (transaction) => {
        // Another publication waits here and then reads the version this
        // one stored: next is asked once, with the latest that stays the
        // latest.
        if (!(await hold(transaction, prototypeId))) {
          return { ok: false, error: "prototype-not-found" };
        }
        const latest = await latestOf(transaction, prototypeId);
        const version = next(latest);
        if (version.number === latest?.number) {
          return { ok: true, value: version };
        }
        if (!(await held(version))) {
          return { ok: false, error: "files-missing" };
        }
        const { number, createdAt } = version;
        await transaction
          .insert(prototypeVersions)
          .values({ prototypeId, number, createdAt });
        await transaction.insert(versionFiles).values(
          [...version.files].map(([path, file]) => ({
            prototypeId,
            number,
            path,
            ...file,
          })),
        );
        const dropped = and(
          eq(versionFiles.prototypeId, prototypeId),
          lte(versionFiles.number, number - keep),
        );
        await transaction
          .insert(looseContents)
          .select(
            transaction
              .selectDistinct({
                prototypeId: versionFiles.prototypeId,
                hash: versionFiles.hash,
                since: sql<Date>`${createdAt.toISOString()}::timestamptz`.as(
                  "since",
                ),
              })
              .from(versionFiles)
              .where(dropped),
          )
          .onConflictDoUpdate(LATEST);
        await transaction.delete(versionFiles).where(dropped);
        await transaction
          .delete(prototypeVersions)
          .where(
            and(
              eq(prototypeVersions.prototypeId, prototypeId),
              lte(prototypeVersions.number, number - keep),
            ),
          );
        return { ok: true, value: version };
      }, LOCK_THEN_READ),
    async sweep(since, remove) {
      // One transaction for each prototype, and for so many of its
      // contents: what is done stays done when a later one fails, and a
      // prototype is held for the removal of that many at most.
      const next = () =>
        database.transaction(async (transaction) => {
          const due = lte(looseContents.since, since);
          const [prototype] = await transaction
            .select({ id: prototypes.id })
            .from(prototypes)
            .where(
              exists(
                transaction
                  .select()
                  .from(looseContents)
                  .where(
                    and(eq(looseContents.prototypeId, prototypes.id), due),
                  ),
              ),
            )
            .orderBy(asc(prototypes.id))
            .limit(1)
            .for("no key update", { skipLocked: true });
          if (prototype === undefined) return undefined;
          const prototypeId = stored(parsePrototypeId(prototype.id));
          const ofPrototype = eq(looseContents.prototypeId, prototypeId);
          // Read once the prototype is held: nothing is claimed anew
          // between this and the removal.
          const loose = await transaction
            .select({
              hash: looseContents.hash,
              used: exists(
                transaction
                  .select()
                  .from(versionFiles)
                  .where(
                    and(
                      eq(versionFiles.prototypeId, looseContents.prototypeId),
                      eq(versionFiles.hash, looseContents.hash),
                    ),
                  ),
              ).mapWith(Boolean),
            })
            .from(looseContents)
            .where(and(ofPrototype, due))
            .orderBy(asc(looseContents.since), asc(looseContents.hash))
            .limit(AT_ONCE);
          const unused = loose
            .filter(({ used }) => !used)
            .map(({ hash }) => stored(parseContentHash(hash)));
          if (unused.length > 0) await remove(prototypeId, unused);
          await transaction.delete(looseContents).where(
            and(
              ofPrototype,
              inArray(
                looseContents.hash,
                loose.map(({ hash }) => hash),
              ),
            ),
          );
          return unused.length;
        }, LOCK_THEN_READ);
      let swept = 0;
      for (let removed = await next(); removed !== undefined; ) {
        swept += removed;
        removed = await next();
      }
      return swept;
    },
  };
}
