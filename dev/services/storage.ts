import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

// Half a minute, for a busy machine. One that stops is known at once.
const ATTEMPTS = 600;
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

// Starts a storage that speaks the S3 protocol on this machine and keeps
// its buckets in directory. mise puts versitygw on the path.
export async function startStorage(at: {
  readonly directory: string;
  readonly port: number;
  readonly region: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  // The files of the certificate and key it answers with. Without them
  // it speaks in the clear.
  readonly tls?: { readonly cert: string; readonly key: string };
}): Promise<{
  readonly endpoint: string;
  // The file where the storage writes down each request it gets.
  readonly log: string;
  readonly stop: () => Promise<void>;
}> {
  const scheme = at.tls === undefined ? "http" : "https";
  const endpoint = `${scheme}://127.0.0.1:${at.port}`;
  const log = join(at.directory, "access.log");
  const buckets = join(at.directory, "buckets");
  await mkdir(buckets, { recursive: true });
  const server = spawn(
    "versitygw",
    [
      "--port",
      `127.0.0.1:${at.port}`,
      "--access",
      at.accessKeyId,
      "--secret",
      at.secretAccessKey,
      "--region",
      at.region,
      "--access-log",
      log,
      ...(at.tls === undefined
        ? []
        : ["--cert", at.tls.cert, "--key", at.tls.key]),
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
  // What it was asked to store is stored: it has nothing to finish.
  const kill = () => void server.kill("SIGKILL");
  // A process that ends without stopping it does not leave it behind.
  process.once("exit", kill);
  const stop = async () => {
    process.off("exit", kill);
    kill();
    await exited;
  };
  try {
    await Promise.race([
      answers(endpoint),
      exited.then(() => {
        throw new Error(`versitygw stopped before it answered: ${complaints}`);
      }),
    ]);
  } catch (error) {
    await stop();
    throw error;
  }
  return { endpoint, log, stop };
}
