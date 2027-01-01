import { existsSync } from "node:fs";
import { join } from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import { migrate } from "../../src/adapters/postgres/migrations.ts";
import { parseDatabaseUrl } from "../../src/adapters/postgres/settings.ts";
import { LIMITS } from "../../src/domain/limits.ts";
import { databaseAt } from "../settings.ts";

// How long the Postgres just started has to take a connection, and for the
// rest as an installation migrates, in milliseconds.
const TIMES = {
  patience: 10_000,
  wait: LIMITS.migrationWaitTime,
  lock: LIMITS.migrationLockTime,
};

// Starts a Postgres on this machine, with the migrations applied, that
// keeps its data in directory. Unless the data is lasting, stopping it
// removes the directory and nothing waits for the disk. Fails with what
// Postgres said when it does not start.
export async function startPostgres(at: {
  readonly directory: string;
  readonly port: number;
  // Whether the next start finds what this one stored.
  readonly lasting?: boolean;
}): Promise<{ readonly url: string; readonly stop: () => Promise<void> }> {
  const lasting = at.lasting === true;
  // What Postgres says until it has started.
  const said: string[] = [];
  let starting = true;
  const hear = (message: unknown) => {
    if (starting) said.push(String(message));
  };
  const postgres = new EmbeddedPostgres({
    databaseDir: at.directory,
    port: at.port,
    user: "postgres",
    password: "postgres",
    persistent: lasting,
    initdbFlags: lasting ? [] : ["--no-sync"],
    postgresFlags: lasting ? [] : ["-c", "fsync=off"],
    onLog: hear,
    onError: hear,
  });
  // The file that tells which Postgres a directory is for. A directory
  // that was not set up to the end has it too, and fails to start.
  const known = existsSync(join(at.directory, "PG_VERSION"));
  const url = databaseAt(at.port);
  const parsed = parseDatabaseUrl(url);
  if (!parsed.ok) throw new Error(parsed.error);
  const stop = () => postgres.stop();
  try {
    if (!known) await postgres.initialise();
    await postgres.start();
  } catch {
    // Nothing runs that could be stopped, and what fails tells nothing.
    throw new Error(`postgres did not start: ${said.join("")}`);
  }
  starting = false;
  try {
    await migrate(parsed.value, TIMES, (error) => console.error(error));
  } catch (error) {
    await stop();
    throw error;
  }
  return { url, stop };
}
