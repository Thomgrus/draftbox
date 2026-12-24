import { existsSync } from "node:fs";
import { join } from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import { migrate } from "../../db/migrate.ts";

// Starts a Postgres on this machine, with the migrations applied, that
// keeps its data in directory. Unless the data is lasting, stopping it
// removes the directory and nothing waits for the disk.
export async function startPostgres(at: {
  readonly directory: string;
  readonly port: number;
  // Whether the next start finds what this one stored.
  readonly lasting?: boolean;
}): Promise<{ readonly url: string; readonly stop: () => Promise<void> }> {
  const lasting = at.lasting === true;
  const postgres = new EmbeddedPostgres({
    databaseDir: at.directory,
    port: at.port,
    user: "postgres",
    password: "postgres",
    persistent: lasting,
    initdbFlags: lasting ? [] : ["--no-sync"],
    postgresFlags: lasting ? [] : ["-c", "fsync=off"],
    onLog() {},
  });
  // The file a Postgres leaves in a directory it has set up.
  const known = existsSync(join(at.directory, "PG_VERSION"));
  const url = `postgres://postgres:postgres@localhost:${at.port}/postgres`;
  const stop = () => postgres.stop();
  try {
    if (!known) await postgres.initialise();
    await postgres.start();
    await migrate(url);
  } catch (error) {
    await stop();
    throw error;
  }
  return { url, stop };
}
