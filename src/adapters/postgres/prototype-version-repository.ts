import type { Pool, PoolClient } from "pg";
import type { PrototypeVersionRepository } from "../../application/ports/driven.ts";
import type { PrototypeId } from "../../domain/prototype.ts";
import { manifestOf, type PrototypeVersion } from "../../domain/version.ts";
import { date, integer, rows, stored, text } from "./row.ts";
import { transaction } from "./transaction.ts";

// One statement, so that a version is read with all of its files. Every
// version has at least its entry page, so the join loses none.
const LATEST_VERSION = `
  SELECT version.number, version.created_at, file.path, file.hash, file.size
  FROM prototype_versions AS version
  JOIN version_files AS file USING (prototype_id, number)
  WHERE version.prototype_id = $1 AND version.number = (
    SELECT max(number) FROM prototype_versions WHERE prototype_id = $1
  )`;

async function latestOf(
  database: Pool | PoolClient,
  prototypeId: PrototypeId,
): Promise<PrototypeVersion | undefined> {
  const files = await rows(database, LATEST_VERSION, [prototypeId]);
  const [first] = files;
  if (first === undefined) return undefined;
  return {
    prototypeId,
    number: integer(first, "number"),
    createdAt: date(first, "created_at"),
    files: stored(
      manifestOf(
        files.map((file) => ({
          path: text(file, "path"),
          hash: text(file, "hash"),
          // The driver hands a bigint column over as text.
          size: Number(text(file, "size")),
        })),
      ),
    ),
  };
}

async function insertVersion(
  client: PoolClient,
  prototypeId: PrototypeId,
  version: PrototypeVersion,
): Promise<void> {
  const files = [...version.files];
  await rows(
    client,
    `INSERT INTO prototype_versions (prototype_id, number, created_at)
     VALUES ($1, $2, $3)`,
    [prototypeId, version.number, version.createdAt],
  );
  await rows(
    client,
    `INSERT INTO version_files (prototype_id, number, path, hash, size)
     SELECT $1, $2, * FROM unnest($3::text[], $4::text[], $5::bigint[])`,
    [
      prototypeId,
      version.number,
      files.map(([path]) => path),
      files.map(([, file]) => file.hash),
      files.map(([, file]) => file.size),
    ],
  );
}

export function postgresPrototypeVersionRepository(
  pool: Pool,
): PrototypeVersionRepository {
  return {
    latest: (prototypeId) => latestOf(pool, prototypeId),
    publish: (prototypeId, next) =>
      transaction(pool, async (client) => {
        // Holds the prototype until the transaction ends, so that another
        // publication waits here and then reads the version this one stored:
        // next is asked once, with the latest that stays the latest.
        await rows(
          client,
          "SELECT FROM prototypes WHERE id = $1 FOR NO KEY UPDATE",
          [prototypeId],
        );
        const latest = await latestOf(client, prototypeId);
        const version = next(latest);
        if (version.number !== latest?.number) {
          await insertVersion(client, prototypeId, version);
        }
        return version;
      }),
  };
}
