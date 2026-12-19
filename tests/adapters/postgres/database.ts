import type { TestProject } from "vitest/node";
import { startThrowawayPostgres } from "../../../db/throwaway-postgres.ts";

declare module "vitest" {
  interface ProvidedContext {
    databaseUrl: string;
  }
}

// Starts a Postgres that lives for one test run and tells the tests where it
// is.
export default async function setup(project: TestProject) {
  const { url, stop } = await startThrowawayPostgres();
  project.provide("databaseUrl", url);
  return stop;
}
