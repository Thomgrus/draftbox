import { spawn } from "node:child_process";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { TestProject } from "vitest/node";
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

const ATTEMPTS = 100;
const PAUSE = 50;

// Resolves once something answers at the address, whatever it answers.
async function answers(address: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await fetch(address);
      return;
    } catch (error) {
      if (attempt === ATTEMPTS) throw error;
      await new Promise((resolve) => setTimeout(resolve, PAUSE));
    }
  }
}

// Starts a storage that speaks the S3 protocol and lives for one test run,
// and tells the tests where it is. mise puts versitygw on the path.
export default async function setup(project: TestProject) {
  const directory = await temporaryDirectory("draftbox-storage-");
  const port = await freePort();
  const storage = {
    endpoint: `http://127.0.0.1:${port}`,
    region: "us-east-1",
    accessKeyId: "draftbox",
    secretAccessKey: "draftbox-secret",
  };
  const log = join(directory, "access.log");
  const buckets = join(directory, "buckets");
  await mkdir(buckets);
  const server = spawn(
    "versitygw",
    [
      "--port",
      `127.0.0.1:${port}`,
      "--access",
      storage.accessKeyId,
      "--secret",
      storage.secretAccessKey,
      "--region",
      storage.region,
      "--access-log",
      log,
      "posix",
      buckets,
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  let complaints = "";
  server.stderr.on("data", (chunk) => {
    complaints += chunk;
  });
  const exited = new Promise<void>((resolve) => {
    server.once("exit", () => resolve());
    server.once("error", () => resolve());
  });
  const stop = async () => {
    // Its data goes with it, so it has nothing to finish.
    server.kill("SIGKILL");
    await exited;
    await rm(directory, { recursive: true, force: true });
  };
  try {
    await Promise.race([
      answers(storage.endpoint),
      exited.then(() => {
        throw new Error(`versitygw stopped before it answered: ${complaints}`);
      }),
    ]);
  } catch (error) {
    await stop();
    throw error;
  }
  project.provide("storage", storage);
  project.provide("storageLog", log);
  return stop;
}
