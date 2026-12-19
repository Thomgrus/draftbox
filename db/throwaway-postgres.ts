import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import EmbeddedPostgres from "embedded-postgres";

// A port nothing listens on, so that several runs can go on at once.
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, () => {
      const address = server.address();
      server.close(() =>
        typeof address === "object" && address !== null
          ? resolve(address.port)
          : reject(new Error("no port")),
      );
    });
  });
}

const DIRECTORY_PREFIX = "draftbox-postgres-";
const ONE_HOUR = 60 * 60 * 1000;

// A run that is killed, as mutation testing does to a run that hangs, never
// gets to remove its data directory. No run lasts an hour, so an older
// directory belongs to no one.
async function removeAbandonedDirectories(): Promise<void> {
  for (const name of await readdir(tmpdir())) {
    if (!name.startsWith(DIRECTORY_PREFIX)) continue;
    const directory = join(tmpdir(), name);
    const { mtimeMs } = await stat(directory);
    if (Date.now() - mtimeMs > ONE_HOUR) {
      await rm(directory, { recursive: true, force: true });
    }
  }
}

// Starts a Postgres that holds nothing but the schema of db/migrations, and
// is thrown away when stop is called.
export async function startThrowawayPostgres(): Promise<{
  readonly url: string;
  readonly stop: () => Promise<void>;
}> {
  await removeAbandonedDirectories();
  const directory = await mkdtemp(join(tmpdir(), DIRECTORY_PREFIX));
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
  const url = `postgres://postgres:postgres@localhost:${port}/postgres?sslmode=disable`;
  const stop = async () => {
    await postgres.stop();
    await rm(directory, { recursive: true, force: true });
  };
  try {
    await postgres.initialise();
    await postgres.start();
    execFileSync("pnpm", ["exec", "dbmate", "--no-dump-schema", "up"], {
      env: { ...process.env, DATABASE_URL: url },
      stdio: "pipe",
    });
  } catch (error) {
    await stop();
    throw error;
  }
  return { url, stop };
}
