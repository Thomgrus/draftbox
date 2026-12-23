import { rm } from "node:fs/promises";
import type { TestProject } from "vitest/node";
import { startStorage } from "../../../dev/services/storage.ts";
import { freePort, temporaryDirectory } from "../../run-resources.ts";

declare module "vitest" {
  interface ProvidedContext {
    storage: {
      readonly endpoint: string;
      readonly region: string;
      readonly accessKeyId: string;
      readonly secretAccessKey: string;
    };
    // The file where the storage writes down each request it gets.
    storageLog: string;
  }
}

const ACCESS = {
  region: "us-east-1",
  accessKeyId: "draftbox",
  secretAccessKey: "draftbox-secret",
};

// Starts a storage that speaks the S3 protocol and lives for one test run,
// and tells the tests where it is.
export default async function setup(project: TestProject) {
  const directory = await temporaryDirectory("draftbox-storage-");
  const discard = () => rm(directory, { recursive: true, force: true });
  try {
    const storage = await startStorage({
      directory,
      port: await freePort(),
      ...ACCESS,
    });
    project.provide("storage", { endpoint: storage.endpoint, ...ACCESS });
    project.provide("storageLog", storage.log);
    return async () => {
      await storage.stop();
      await discard();
    };
  } catch (error) {
    await discard();
    throw error;
  }
}
