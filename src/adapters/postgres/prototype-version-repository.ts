import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  type SQL,
  sql,
  sum,
} from "drizzle-orm";
import type { PrototypeVersionRepository } from "../../application/ports/driven.ts";
import { type ClientId, parseClientId } from "../../domain/agent.ts";
import { type PrototypeId, parsePrototypeId } from "../../domain/prototype.ts";
import {
  manifestOf,
  type PrototypeVersion,
  parseContentHash,
} from "../../domain/version.ts";
import { type Database, LOCK_THEN_READ, type Transaction } from "./database.ts";
import { withoutValues } from "./failure.ts";
import { pictureOf } from "./preview-repository.ts";
import { stored } from "./row.ts";
import {
  looseContents,
  prototypePreviews,
  prototypes,
  prototypeVersions,
  versionFiles,
} from "./schema.ts";

function storedClient(client: string | null): ClientId | undefined {
  return client === null ? undefined : stored(parseClientId(client));
}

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
    client: storedClient(latest.client),
  };
}

// Holds the prototype until the transaction ends, against the other
// publications, claims and sweeps of its contents, which wait, and
// against its deletion. undefined when no prototype has this id.
async function hold(transaction: Transaction, prototypeId: PrototypeId) {
  const [held] = await transaction
    .select()
    .from(prototypes)
    .where(eq(prototypes.id, prototypeId))
    .for("no key update");
  return held;
}

// A content that is already written down for the sweep keeps the later
// of its two instants.
const LATEST = {
  target: [looseContents.prototypeId, looseContents.hash],
  set: {
    since: sql`greatest(${looseContents.since}, excluded.${sql.identifier(looseContents.since.name)})`,
  },
};

// The contents of a prototype, among those with these hashes, that the
// sweep is removing.
function beingRemoved(prototypeId: PrototypeId, hashes: readonly string[]) {
  return and(
    eq(looseContents.prototypeId, prototypeId),
    inArray(looseContents.hash, [...hashes]),
    isNotNull(looseContents.removingSince),
  );
}

// How many contents of a prototype a sweep takes at once: few enough for
// the storage to remove them well within the removal time.
const AT_ONCE = 100;

// now is the instant the database reads on its clock, as it is written in
// a statement: the tests of this repository make time go by there.
export function postgresPrototypeVersionRepository(
  database: Database,
  now: () => SQL = () => sql`now()`,
): PrototypeVersionRepository {
  return {
    latest: (prototypeId) => latestOf(database, prototypeId),
    async recent(prototypeId, most) {
      const versions = await database
        .select({
          number: prototypeVersions.number,
          createdAt: prototypeVersions.createdAt,
          files: count(),
          size: sum(versionFiles.size).mapWith(Number),
          client: prototypeVersions.client,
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
        .limit(most);
      return versions.map((version) => ({
        ...version,
        client: storedClient(version.client),
      }));
    },
    async latestOfEach(prototypeIds) {
      const latest = await database
        .selectDistinctOn([prototypeVersions.prototypeId], {
          prototypeId: prototypeVersions.prototypeId,
          number: prototypeVersions.number,
          createdAt: prototypeVersions.createdAt,
          pictured: sql<boolean>`${isNotNull(prototypePreviews.prototypeId)}`,
        })
        .from(prototypeVersions)
        .leftJoin(prototypePreviews, pictureOf(prototypeVersions))
        .where(inArray(prototypeVersions.prototypeId, [...prototypeIds]))
        .orderBy(prototypeVersions.prototypeId, desc(prototypeVersions.number));
      return new Map(
        latest.map(({ prototypeId, ...version }) => [
          stored(parsePrototypeId(prototypeId)),
          version,
        ]),
      );
    },
    claim: (prototypeId, hashes, from) =>
      database.transaction(async (transaction) => {
        if ((await hold(transaction, prototypeId)) === undefined) {
          return { ok: false, error: "prototype-not-found" };
        }
        // Each once: the database changes no row twice in a statement. A
        // list of none is no list for it.
        const named = [...new Set(hashes)];
        if (named.length === 0) return { ok: true, value: undefined };
        const removing = await transaction.$count(
          looseContents,
          beingRemoved(prototypeId, named),
        );
        if (removing > 0) return { ok: false, error: "removal-under-way" };
        await transaction
          .insert(looseContents)
          .values(named.map((hash) => ({ prototypeId, hash, since: from })))
          .onConflictDoUpdate(LATEST);
        return { ok: true, value: undefined };
      }, LOCK_THEN_READ),
    async removal(prototypeId) {
      const [found] = await database
        .select({ removal: prototypes.removal })
        .from(prototypes)
        .where(eq(prototypes.id, prototypeId));
      return found?.removal;
    },
    publish: (prototypeId, next, seen, keep) =>
      database.transaction(async (transaction) => {
        // Another publication waits here and then reads the version this
        // one stored: next is asked once, with the latest that stays the
        // latest.
        const held = await hold(transaction, prototypeId);
        if (held === undefined) {
          return { ok: false, error: "prototype-not-found" };
        }
        const latest = await latestOf(transaction, prototypeId);
        const version = next(latest);
        if (version.number === latest?.number) {
          return { ok: true, value: version };
        }
        const removing = await transaction.$count(
          looseContents,
          beingRemoved(
            prototypeId,
            [...version.files.values()].map(({ hash }) => hash),
          ),
        );
        if (held.removal !== seen || removing > 0) {
          return { ok: false, error: "files-missing" };
        }
        const { number, createdAt, client } = version;
        await transaction
          .insert(prototypeVersions)
          .values({ prototypeId, number, createdAt, client });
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
        // A version used them, so the sweep is removing none of them.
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
                removingSince: sql<null>`null::timestamptz`.as(
                  "removing_since",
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
    async sweep({ claimedBy, sendTime, removalTime }, removal) {
      const ago = (time: number) =>
        sql`${now()} - make_interval(secs => ${time / 1000})`;
      // What the sweep is due to look at: what was claimed long enough
      // ago, and what a sweep that did not end was removing.
      const due = or(
        and(
          isNull(looseContents.removingSince),
          lte(looseContents.since, claimedBy),
        ),
        lte(looseContents.removingSince, ago(removalTime)),
      );
      // The contents of one prototype that are to be removed from the
      // storage, written down as being removed since an instant, which
      // tells this removal from any other, when there are any. The instant
      // is the database's, as are those it is later compared with: the
      // clocks of the machines that sweep have no say in how old a removal
      // is. undefined once there is no prototype left to look at.
      const mark = () =>
        database.transaction(async (transaction) => {
          const [found] = await transaction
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
            .limit(1);
          if (found === undefined) return undefined;
          const prototypeId = stored(parsePrototypeId(found.id));
          // Held in a statement of its own: one that both chose and held
          // would find no prototype at all when this one is deleted while
          // it waits, with others still to look at. Deleted, it has no
          // content left to find below.
          await hold(transaction, prototypeId);
          const ofPrototype = eq(looseContents.prototypeId, prototypeId);
          // Read once the prototype is held: no version comes to use one
          // of them between this and what is written down.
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
          const hashesOf = (used: boolean) =>
            loose.filter((each) => each.used === used).map(({ hash }) => hash);
          await transaction
            .delete(looseContents)
            .where(
              and(ofPrototype, inArray(looseContents.hash, hashesOf(true))),
            );
          const [marked] = await transaction
            .update(looseContents)
            .set({ removingSince: now() })
            .where(
              and(ofPrototype, inArray(looseContents.hash, hashesOf(false))),
            )
            // As text: a date would lose what the database keeps of it
            // past the millisecond.
            .returning({
              since: sql<string>`${looseContents.removingSince}::text`,
            });
          return {
            prototypeId,
            hashes: hashesOf(false).map((hash) =>
              stored(parseContentHash(hash)),
            ),
            since: marked?.since,
          };
        }, LOCK_THEN_READ);
      const mine = (
        prototypeId: PrototypeId,
        hashes: readonly string[],
        since: string,
      ) =>
        and(
          beingRemoved(prototypeId, hashes),
          sql`${looseContents.removingSince} = ${since}::timestamptz`,
        );
      // How many of them are still this sweep's to remove, and have been
      // for less than a time when one is given. One statement, with
      // nothing held once it has answered.
      const still = async (
        prototypeId: PrototypeId,
        hashes: readonly string[],
        since: string,
        time?: number,
      ) => {
        try {
          return await database.$count(
            looseContents,
            and(
              mine(prototypeId, hashes, since),
              time === undefined
                ? undefined
                : gt(looseContents.removingSince, ago(time)),
            ),
          );
        } catch (error) {
          throw withoutValues(error);
        }
      };
      // Forgets what this sweep said it was removing since an instant,
      // unless another took it over since, as one more removal of the
      // prototype.
      const forget = (
        prototypeId: PrototypeId,
        hashes: readonly string[],
        since: string,
      ) =>
        database.transaction(async (transaction) => {
          await transaction
            .update(prototypes)
            .set({ removal: sql`default` })
            .where(eq(prototypes.id, prototypeId));
          await transaction
            .delete(looseContents)
            .where(mine(prototypeId, hashes, since));
        }, LOCK_THEN_READ);
      let removed = 0;
      const failures: unknown[] = [];
      for (;;) {
        const remove = await removal();
        const marked = await mark();
        if (marked === undefined) return { removed, failures };
        const { prototypeId, hashes, since } = marked;
        if (since === undefined) continue;
        try {
          await remove(
            prototypeId,
            hashes,
            async () =>
              (await still(prototypeId, hashes, since, sendTime)) ===
              hashes.length,
          );
        } catch (failure) {
          // Marked as they are, they are not due again before they are
          // abandoned. With none of them this sweep's any more, there is
          // no failure to tell: they went with their prototype, or are
          // another sweep's to remove and to tell of.
          const left = await still(prototypeId, hashes, since);
          if (left > 0) failures.push(failure);
          continue;
        }
        await forget(prototypeId, hashes, since);
        removed += hashes.length;
      }
    },
  };
}
