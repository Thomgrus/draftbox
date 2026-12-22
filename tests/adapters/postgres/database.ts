import { rm } from "node:fs/promises";
import EmbeddedPostgres from "embedded-postgres";
import type { TestProject } from "vitest/node";
import { migrate } from "../../../db/migrate.ts";
import { freePort, temporaryDirectory } from "../../run-resources.ts";

declare module "vitest" {
  interface ProvidedContext {
    databaseUrl: string;
  }
}

// Starts a Postgres that lives for one test run, with the migrations applied,
// and tells the tests where it is.
export default async function setup(project: TestProject) {
  const directory = await temporaryDirectory("draftbox-postgres-");
  const port = await freePort();
  const postgres = new EmbeddedPostgres({
    databaseDir: directory,
    port,
    user: "postgres",
    password: "postgres",
    persistent: false,
    // The data is thrown away after the run, so nothing waits for the disk.
    initdbFlags: ["--no-sync"],
    postgresFlags: ["-c", "fsync=off"],
    onLog() {},
  });
  const url = `postgres://postgres:postgres@localhost:${port}/postgres`;
  const stop = async () => {
    await postgres.stop();
    await rm(directory, { recursive: true, force: true });
  };
  try {
    await postgres.initialise();
    await postgres.start();
    await migrate(url);
  } catch (error) {
    await stop();
    throw error;
  }
  project.provide("databaseUrl", url);
  return stop;
}
