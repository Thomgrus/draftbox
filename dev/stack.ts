// The whole application on this machine: a Postgres, a storage and an
// identity provider of its own, and the application started the way an
// installation starts it. dev/run.ts starts it, tells it to stop with one
// SIGTERM, and holds the other end of its standard input: when that
// closes, what started it is gone, and it stops.
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile } from "node:fs/promises";
import { Socket } from "node:net";
import { join, resolve } from "node:path";
import tls from "node:tls";
import { AwsClient } from "aws4fetch";
import { allowUploadsFrom } from "../src/adapters/s3/browser-uploads.ts";
import { parseS3Settings } from "../src/adapters/s3/settings.ts";
import { startPostgres } from "./services/postgres.ts";
import { startProvider } from "./services/provider.ts";
import { startStorage } from "./services/storage.ts";

// Where it keeps what it stores, and the first of the four ports in a row
// that it listens on. The tests in a browser run it elsewhere, so that
// they and a mise run dev leave each other alone.
const {
  PATH,
  DRAFTBOX_DEV_DATA = ".dev",
  DRAFTBOX_DEV_PORT = "8443",
} = process.env;
// A whole path: the storage reads it from a directory of its own.
const DATA = resolve(DRAFTBOX_DEV_DATA);
const FIRST = Number(DRAFTBOX_DEV_PORT);
if (!Number.isInteger(FIRST)) throw new Error("DRAFTBOX_DEV_PORT is no port");
const PORTS = {
  app: FIRST,
  provider: FIRST + 1,
  storage: FIRST + 2,
  postgres: FIRST + 3,
};
const ORIGIN = `https://draftbox.localhost:${PORTS.app}`;
const PROTOTYPES = "prototypes.localhost";
// Nothing but this machine reaches the storage and the provider, so what
// lets in is no secret.
const STORAGE = {
  region: "us-east-1",
  accessKeyId: "draftbox",
  secretAccessKey: "draftbox-secret",
};
const BUCKET = "draftbox";
const CLIENT = { id: "draftbox", secret: "draftbox-secret" };
// How long the storage has to say that it took a rule, in milliseconds.
const STORAGE_PATIENCE = 10_000;

// Told to stop, it lets the application finish what it is doing, then
// stops what the application runs on. Told while it starts, it finishes
// the step it is at and starts nothing more.
let told = false;
let application: ChildProcess | undefined;
function stop(): void {
  // Once: the application takes the same signal twice as an order to end
  // at once.
  if (!told) application?.kill("SIGTERM");
  told = true;
}

// The Postgres that is started here comes with handlers of its own, which
// end this process as soon as it is told to stop, or by themselves when
// it has nothing left to wait for. What stops, and when, is decided here.
// A signal is never without a handler meanwhile: one that came while this
// file was loading would be lost.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  const theirs = process.listeners(signal);
  process.on(signal, stop);
  for (const handler of theirs) process.off(signal, handler);
}
for (const event of ["exit", "beforeExit"]) process.removeAllListeners(event);
// Listened to without being a reason to go on once everything stopped.
process.stdin.resume();
if (process.stdin instanceof Socket) process.stdin.unref();
process.stdin.once("end", stop);

class ToldToStop extends Error {}
function unlessTold(): void {
  if (told) throw new ToldToStop();
}

// mise puts mkcert on the path. Fails with what mkcert said.
function mkcert(...told: string[]): string {
  return execFileSync("mkcert", told, { encoding: "utf8", stdio: "pipe" });
}

// A certificate for every name the application and its services answer
// at, made anew from the authority that mkcert keeps on this machine, so
// that it is never one of an authority that is gone.
async function certificate() {
  const cert = join(DATA, "cert.pem");
  const key = join(DATA, "key.pem");
  mkcert(
    "-cert-file",
    cert,
    "-key-file",
    key,
    "draftbox.localhost",
    `*.${PROTOTYPES}`,
    "127.0.0.1",
  );
  const authority = join(mkcert("-CAROOT").trim(), "rootCA.pem");
  return { cert, key, authority };
}

await mkdir(DATA, { recursive: true });
const files = await certificate();
tls.setDefaultCACertificates([
  ...tls.getCACertificates("default"),
  await readFile(files.authority, "utf8"),
]);

const started: { readonly stop: () => Promise<void> }[] = [];
async function stopAll() {
  for (const service of started.reverse()) await service.stop();
}

try {
  unlessTold();
  const postgres = await startPostgres({
    directory: join(DATA, "postgres"),
    port: PORTS.postgres,
    lasting: true,
  });
  started.push(postgres);
  unlessTold();
  const storage = await startStorage({
    directory: join(DATA, "storage"),
    port: PORTS.storage,
    tls: files,
    ...STORAGE,
  });
  started.push(storage);
  unlessTold();
  // Makes the bucket, or finds it made by an earlier run.
  const root = new AwsClient({ ...STORAGE, service: "s3" });
  const made = await root.fetch(`${storage.endpoint}/${BUCKET}`, {
    method: "PUT",
  });
  if (!made.ok && made.status !== 409) {
    throw new Error(`bucket not made: ${made.status}`);
  }
  const bucket = parseS3Settings({
    endpoint: storage.endpoint,
    bucket: BUCKET,
    ...STORAGE,
  });
  if (!bucket.ok) throw new Error(bucket.error);
  // The pages send the files of a version from the browser.
  await allowUploadsFrom(ORIGIN, bucket.value, STORAGE_PATIENCE);
  unlessTold();
  const provider = await startProvider({
    port: PORTS.provider,
    tls: {
      cert: await readFile(files.cert, "utf8"),
      key: await readFile(files.key, "utf8"),
    },
    client: CLIENT,
    redirectUri: `${ORIGIN}/sign-in/callback`,
    // Whoever signs in is who they say they are.
    account: (id) => ({ email: id, verified: true }),
    // Its pages import a font from the network, and show once they have it.
    async first(context, next) {
      await next();
      if (typeof context.body !== "string") return;
      context.body = context.body.replace(/@import url\([^)]*\);/, "");
    },
  });
  started.push(provider);
  unlessTold();

  // Nothing of the environment of this process but where its programs
  // are: what the application reads is all here, and nothing tells its
  // telemetry where to go.
  application = spawn(
    process.execPath,
    [
      "--import",
      "./dist/composition/telemetry.js",
      // The one client that can ask to act for someone on this machine.
      "--import",
      import.meta.resolve("./known-agent.ts"),
      "dist/composition/main.js",
    ],
    {
      env: {
        PATH,
        NODE_EXTRA_CA_CERTS: files.authority,
        DRAFTBOX_ORIGIN: ORIGIN,
        DRAFTBOX_PROTOTYPES_DOMAIN: PROTOTYPES,
        DRAFTBOX_CREATORS: "owner@example.com",
        DATABASE_URL: postgres.url,
        DRAFTBOX_STORAGE_ENDPOINT: storage.endpoint,
        DRAFTBOX_STORAGE_REGION: STORAGE.region,
        DRAFTBOX_STORAGE_BUCKET: BUCKET,
        DRAFTBOX_STORAGE_ACCESS_KEY_ID: STORAGE.accessKeyId,
        DRAFTBOX_STORAGE_SECRET_ACCESS_KEY: STORAGE.secretAccessKey,
        DRAFTBOX_OIDC_ISSUER: provider.issuer,
        DRAFTBOX_OIDC_CLIENT_ID: CLIENT.id,
        DRAFTBOX_OIDC_CLIENT_SECRET: CLIENT.secret,
        // What the page about privacy is made of.
        DRAFTBOX_PUBLISHER: "Ada Example",
        DRAFTBOX_CONTACT: "privacy@example.com",
        DRAFTBOX_PRIVACY_EN: `This one runs on a machine of Ada Example, for trials.

Nothing it keeps leaves that machine.`,
        DRAFTBOX_PRIVACY_FR: `Celle-ci tourne sur une machine d’Ada Example, pour des essais.

Rien de ce qu’elle garde ne quitte cette machine.`,
        PORT: String(PORTS.app),
        DRAFTBOX_TLS_CERT: files.cert,
        DRAFTBOX_TLS_KEY: files.key,
      },
      stdio: "inherit",
    },
  );
  const [code] = await once(application, "exit");
  process.exitCode = code === 0 ? 0 : 1;
} catch (error) {
  if (!(error instanceof ToldToStop)) throw error;
} finally {
  await stopAll();
}
