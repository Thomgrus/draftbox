import type { Pool, PoolClient } from "pg";
import type { PrototypeVersionRepository } from "../../application/ports/driven.ts";
import type { PrototypeId } from "../../domain/prototype.ts";
import { manifestOf, type PrototypeVersion } from "../../domain/version.ts";
import {
  insertVersion,
  insertVersionFiles,
  latestVersion,
  lockPrototype,
} from "./prototype-version.queries.ts";
import { stored } from "./row.ts";
import { transaction } from "./transaction.ts";

async function latestOf(
  database: Pool | PoolClient,
  prototypeId: PrototypeId,
): Promise<PrototypeVersion | undefined> {
  const files = await latestVersion.run({ prototypeId }, database);
  const [first] = files;
  if (first === undefined) return undefined;
  return {
    prototypeId,
    number: first.number,
    createdAt: first.created_at,
    files: stored(
      manifestOf(
        files.map((file) => ({
          path: file.path,
          hash: file.hash,
          // The driver hands a bigint column over as text.
          size: Number(file.size),
        })),
      ),
    ),
  };
}

async function storeVersion(
  client: PoolClient,
  prototypeId: PrototypeId,
  version: PrototypeVersion,
): Promise<void> {
  const files = [...version.files];
  const { number, createdAt } = version;
  await insertVersion.run({ prototypeId, number, createdAt }, client);
  await insertVersionFiles.run(
    {
      prototypeId,
      number,
      paths: files.map(([path]) => path),
      hashes: files.map(([, file]) => file.hash),
      sizes: files.map(([, file]) => file.size),
    },
    client,
  );
}

export function postgresPrototypeVersionRepository(
  pool: Pool,
): PrototypeVersionRepository {
  return {
    latest: (prototypeId) => latestOf(pool, prototypeId),
    publish: (prototypeId, next) =>
      transaction(pool, async (client) => {
        await lockPrototype.run({ prototypeId }, client);
        const latest = await latestOf(client, prototypeId);
        const version = next(latest);
        if (version.number !== latest?.number) {
          await storeVersion(client, prototypeId, version);
        }
        return version;
      }),
  };
}
