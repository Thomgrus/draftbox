import {
  and,
  asc,
  type Column,
  desc,
  eq,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
} from "drizzle-orm";
import type { PreviewRepository } from "../../application/ports/driven.ts";
import { parsePreviewPicture } from "../../domain/preview.ts";
import { type PrototypeId, parsePrototypeId } from "../../domain/prototype.ts";
import type { Database } from "./database.ts";
import { stored } from "./row.ts";
import { prototypePreviews, prototypeVersions } from "./schema.ts";

const { number, picture, failures } = prototypePreviews;
const excluded = (column: { readonly name: string }) =>
  sql`excluded.${sql.identifier(column.name)}`;

// Joins what is known of how a version looks to that version, when it has a
// picture.
export const pictureOf = (version: {
  readonly prototypeId: Column;
  readonly number: Column;
}) =>
  and(
    eq(prototypePreviews.prototypeId, version.prototypeId),
    eq(number, version.number),
    isNotNull(picture),
  );

export function postgresPreviewRepository(
  database: Database,
): PreviewRepository {
  // One statement, which writes of a version only while that version is
  // stored: it waits for a transaction that is deleting it, and then finds
  // none.
  const written = (
    prototypeId: PrototypeId,
    of: number,
    shot: { readonly picture: Uint8Array | null; readonly failures: number },
  ) =>
    database.insert(prototypePreviews).select(
      database
        .select({
          prototypeId: prototypeVersions.prototypeId,
          number: prototypeVersions.number,
          picture: sql<Uint8Array | null>`${shot.picture}::bytea`.as("picture"),
          failures: sql<number>`${shot.failures}::smallint`.as("failures"),
        })
        .from(prototypeVersions)
        .where(
          and(
            eq(prototypeVersions.prototypeId, prototypeId),
            eq(prototypeVersions.number, of),
          ),
        )
        .for("key share"),
    );
  return {
    async missing(tries) {
      const latest = database
        .selectDistinctOn([prototypeVersions.prototypeId], {
          prototypeId: prototypeVersions.prototypeId,
          number: prototypeVersions.number,
          createdAt: prototypeVersions.createdAt,
        })
        .from(prototypeVersions)
        .orderBy(
          asc(prototypeVersions.prototypeId),
          desc(prototypeVersions.number),
        )
        .as("latest");
      const found = await database
        .select({ id: latest.prototypeId })
        .from(latest)
        .leftJoin(
          prototypePreviews,
          and(
            eq(prototypePreviews.prototypeId, latest.prototypeId),
            eq(number, latest.number),
          ),
        )
        .where(
          or(
            isNull(prototypePreviews.prototypeId),
            and(isNull(picture), lt(failures, tries)),
          ),
        )
        .orderBy(desc(latest.createdAt), asc(latest.prototypeId));
      return found.map(({ id }) => stored(parsePrototypeId(id)));
    },
    async keep(prototypeId, of, taken) {
      await written(prototypeId, of, {
        picture: taken,
        failures: 0,
      }).onConflictDoUpdate({
        target: prototypePreviews.prototypeId,
        set: {
          number: excluded(number),
          picture: excluded(picture),
          failures: excluded(failures),
        },
        setWhere: sql`${number} <= ${excluded(number)}`,
      });
    },
    async noteFailure(prototypeId, of) {
      await written(prototypeId, of, {
        picture: null,
        failures: 1,
      }).onConflictDoUpdate({
        target: prototypePreviews.prototypeId,
        set: {
          number: excluded(number),
          picture: excluded(picture),
          // One more of the same version, or the first of a newer one.
          failures: sql`CASE WHEN ${number} = ${excluded(number)} THEN ${failures} + 1 ELSE ${excluded(failures)} END`,
        },
        setWhere: sql`${number} < ${excluded(number)} OR (${number} = ${excluded(number)} AND ${picture} IS NULL)`,
      });
    },
    async find(prototypeId, of) {
      const [found] = await database
        .select({ picture })
        .from(prototypePreviews)
        .where(
          and(eq(prototypePreviews.prototypeId, prototypeId), eq(number, of)),
        );
      // A row with none tells how many times nobody could take it.
      return found?.picture
        ? stored(parsePreviewPicture(new Uint8Array(found.picture)))
        : undefined;
    },
  };
}
