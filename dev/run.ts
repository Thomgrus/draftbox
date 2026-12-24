// Runs the whole application on this machine, for a browser of this
// machine: a Postgres, a storage and an identity provider of its own, and
// the application started the way an installation starts it. What it
// stores is kept in .dev between runs.
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import tls from "node:tls";
import { AwsClient } from "aws4fetch";
import { startPostgres } from "./services/postgres.ts";
import { startProvider } from "./services/provider.ts";
import { startStorage } from "./services/storage.ts";

// Whole paths: the storage reads them from a directory of its own.
const DATA = resolve(".dev");
const PORTS = { app: 8443, provider: 8444, storage: 8445, postgres: 8446 };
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

// mise puts mkcert on the path.
function mkcert(...told: string[]): string {
  return execFileSync("mkcert", told, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

// A certificate for every name the application and its services answer
// at, signed by the authority that mkcert keeps on this machine and has
// this machine and its browsers trust. mkcert says what it does, and asks
// for the rights it needs, the first time.
async function certificate() {
  execFileSync("mkcert", ["-install"], { stdio: "inherit" });
  const cert = join(DATA, "cert.pem");
  const key = join(DATA, "key.pem");
  if (!existsSync(cert)) {
    mkcert(
      "-cert-file",
      cert,
      "-key-file",
      key,
      "draftbox.localhost",
      `*.${PROTOTYPES}`,
      "127.0.0.1",
    );
  }
  return { cert, key, authority: join(mkcert("-CAROOT"), "rootCA.pem") };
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
  const postgres = await startPostgres({
    directory: join(DATA, "postgres"),
    port: PORTS.postgres,
    lasting: true,
  });
  started.push(postgres);
  const storage = await startStorage({
    directory: join(DATA, "storage"),
    port: PORTS.storage,
    tls: files,
    ...STORAGE,
  });
  started.push(storage);
  // Makes the bucket, or finds it made by an earlier run.
  const root = new AwsClient({ ...STORAGE, service: "s3" });
  const made = await root.fetch(`${storage.endpoint}/${BUCKET}`, {
    method: "PUT",
  });
  if (!made.ok && made.status !== 409) {
    throw new Error(`bucket not made: ${made.status}`);
  }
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
  });
  started.push(provider);

  // Nothing of the environment of this process but where its programs
  // are: what the application reads is all here.
  const application = spawn(process.execPath, ["src/composition/main.ts"], {
    env: {
      PATH: process.env["PATH"],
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
      PORT: String(PORTS.app),
      DRAFTBOX_TLS_CERT: files.cert,
      DRAFTBOX_TLS_KEY: files.key,
    },
    stdio: "inherit",
    // A terminal that interrupts this process does not also interrupt the
    // application: it is told once, below.
    detached: true,
  });
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => application.kill(signal));
  }
  const [code] = await once(application, "exit");
  process.exitCode = code === 0 ? 0 : 1;
} finally {
  await stopAll();
}
