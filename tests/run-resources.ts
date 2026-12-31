import { randomInt } from "node:crypto";
import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Linux takes a port from 32768 up for each connection that goes out, and
// macOS from 49152. One it gave out itself could be taken again by any
// connection of the tests before the server that asked for it listens.
const PORTS = { from: 20_000, to: 32_768 };

// A port nothing listens on, so that several runs can go on at once.
export async function freePort(): Promise<number> {
  for (;;) {
    const port = randomInt(PORTS.from, PORTS.to);
    if (await isFree(port)) return port;
  }
}

function isFree(port: number): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", (error: NodeJS.ErrnoException) =>
      error.code === "EADDRINUSE" ? resolve(false) : reject(error),
    );
    server.listen(port, () => server.close(() => resolve(true)));
  });
}

const ONE_HOUR = 60 * 60 * 1000;

// A new directory for the data of one run. A run that is killed, as mutation
// testing does to a run that hangs, never gets to remove its own. No run
// lasts an hour, so an older directory with this prefix belongs to no one
// and goes first.
export async function temporaryDirectory(prefix: string): Promise<string> {
  for (const name of await readdir(tmpdir())) {
    if (!name.startsWith(prefix)) continue;
    const directory = join(tmpdir(), name);
    const { mtimeMs } = await stat(directory);
    if (Date.now() - mtimeMs > ONE_HOUR) {
      await rm(directory, { recursive: true, force: true });
    }
  }
  return mkdtemp(join(tmpdir(), prefix));
}
