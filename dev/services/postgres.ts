import EmbeddedPostgres from "embedded-postgres";
import { migrate } from "../../db/migrate.ts";

// Starts a Postgres on this machine, with the migrations applied, that
// keeps its data in directory for as long as it runs: stopping it removes
// the directory. Nothing waits for the disk, since no data is meant to
// last.
export async function startPostgres(at: {
  readonly directory: string;
  readonly port: number;
}): Promise<{ readonly url: string; readonly stop: () => Promise<void> }> {
  const postgres = new EmbeddedPostgres({
    databaseDir: at.directory,
    port: at.port,
    user: "postgres",
    password: "postgres",
    persistent: false,
    initdbFlags: ["--no-sync"],
    postgresFlags: ["-c", "fsync=off"],
    onLog() {},
  });
  const url = `postgres://postgres:postgres@localhost:${at.port}/postgres`;
  const stop = () => postgres.stop();
  try {
    await postgres.initialise();
    await postgres.start();
    await migrate(url);
  } catch (error) {
    await stop();
    throw error;
  }
  return { url, stop };
}
