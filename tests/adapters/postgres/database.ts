import { rm } from "node:fs/promises";
import type { TestProject } from "vitest/node";
import { startPostgres } from "../../../dev/services/postgres.ts";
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
  const discard = () => rm(directory, { recursive: true, force: true });
  try {
    const postgres = await startPostgres({ directory, port: await freePort() });
    project.provide("databaseUrl", postgres.url);
    return async () => {
      await postgres.stop();
      await discard();
    };
  } catch (error) {
    await discard();
    throw error;
  }
}
