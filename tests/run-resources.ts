import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

// A port nothing listens on, so that several runs can go on at once.
export function freePort(): Promise<number> {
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
