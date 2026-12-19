// PgTyped reads each query of src/**/*.sql, asks a Postgres that has the
// schema what it takes and returns, and writes that down as types in a
// .queries.ts file next to it. This regenerates those files and fails when
// that changed them: the types the code was checked against were not those of
// the queries and schema at hand.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { glob, readFile, rm } from "node:fs/promises";
import { startThrowawayPostgres } from "./throwaway-postgres.ts";

const GENERATED_SUFFIX = ".queries.ts";

async function generated(): Promise<ReadonlyMap<string, string>> {
  const contents = new Map<string, string>();
  for await (const file of glob(`src/**/*${GENERATED_SUFFIX}`)) {
    // A query file that is gone must not leave its types behind.
    if (existsSync(file.replace(GENERATED_SUFFIX, ".sql"))) {
      contents.set(file, await readFile(file, "utf8"));
    } else {
      await rm(file);
    }
  }
  return contents;
}

async function generate(): Promise<boolean> {
  const { url, stop } = await startThrowawayPostgres();
  try {
    const pgtyped = spawnSync(
      "pnpm",
      ["exec", "pgtyped", "--config", "pgtyped.json", "--uri", url],
      { encoding: "utf8" },
    );
    if (pgtyped.status !== 0) console.error(pgtyped.stdout, pgtyped.stderr);
    return pgtyped.status === 0;
  } finally {
    await stop();
  }
}

const before = new Map<string, string>();
for await (const file of glob(`src/**/*${GENERATED_SUFFIX}`)) {
  before.set(file, await readFile(file, "utf8"));
}
let upToDate = await generate();
const after = await generated();
for (const file of [...new Set([...before.keys(), ...after.keys()])].sort()) {
  if (before.get(file) !== after.get(file)) {
    console.error(`${file}: was out of date and is regenerated, check it in`);
    upToDate = false;
  }
}
// Not process.exitCode: the embedded Postgres ends the process on its own
// terms once it is stopped.
process.exit(upToDate ? 0 : 1);
