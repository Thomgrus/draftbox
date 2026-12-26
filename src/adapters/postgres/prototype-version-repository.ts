import { and, count, desc, eq, sum } from "drizzle-orm";
import type { PrototypeVersionRepository } from "../../application/ports/driven.ts";
import type { PrototypeId } from "../../domain/prototype.ts";
import { manifestOf, type PrototypeVersion } from "../../domain/version.ts";
import { type Database, LOCK_THEN_READ } from "./database.ts";
import { stored } from "./row.ts";
import { prototypes, prototypeVersions, versionFiles } from "./schema.ts";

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
    publish: (prototypeId, next) =>
      database.transaction(async (transaction) => {
        // Holds the prototype until the transaction ends, so that another
        // publication waits here and then reads the version this one stored:
        // next is asked once, with the latest that stays the latest.
        const [held] = await transaction
          .select()
          .from(prototypes)
          .where(eq(prototypes.id, prototypeId))
          .for("no key update");
        if (held === undefined) return undefined;
        const latest = await latestOf(transaction, prototypeId);
        const version = next(latest);
        if (version.number !== latest?.number) {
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
        }
        return version;
      }, LOCK_THEN_READ),
  };
}
