// What the stack of this machine shares with what is run beside it.
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const { PATH, DRAFTBOX_DEV_PORT = "8443" } = process.env;

// The first port of the stack of mise run dev, unless told otherwise.
export const FIRST_PORT = Number(DRAFTBOX_DEV_PORT);
if (!Number.isInteger(FIRST_PORT)) {
  throw new Error("DRAFTBOX_DEV_PORT is no port");
}

// The four ports in a row that a stack listens on, from the first.
export const portsFrom = (first: number) => ({
  app: first,
  provider: first + 1,
  storage: first + 2,
  postgres: first + 3,
});

// Nothing but this machine reaches the storage, so what lets in is no
// secret.
export const STORAGE = {
  region: "us-east-1",
  accessKeyId: "draftbox",
  secretAccessKey: "draftbox-secret",
};
export const BUCKET = "draftbox";

// mise puts mkcert on the path. Fails with what mkcert said.
export function mkcert(...told: string[]): string {
  return execFileSync("mkcert", told, { encoding: "utf8", stdio: "pipe" });
}

// Where a Postgres of this machine that listens on port is reached.
export const databaseAt = (port: number) =>
  `postgres://postgres:postgres@localhost:${port}/postgres`;

// What a program of the application reads to work on what the stack at these
// ports keeps, and nothing else of the environment of this process but where
// its own programs are.
export const keptAt = (ports: ReturnType<typeof portsFrom>) => ({
  PATH,
  // The storage shows a certificate of the authority that mkcert keeps.
  NODE_EXTRA_CA_CERTS: join(mkcert("-CAROOT").trim(), "rootCA.pem"),
  DATABASE_URL: databaseAt(ports.postgres),
  DRAFTBOX_STORAGE_ENDPOINT: `https://127.0.0.1:${ports.storage}`,
  DRAFTBOX_STORAGE_REGION: STORAGE.region,
  DRAFTBOX_STORAGE_BUCKET: BUCKET,
  DRAFTBOX_STORAGE_ACCESS_KEY_ID: STORAGE.accessKeyId,
  DRAFTBOX_STORAGE_SECRET_ACCESS_KEY: STORAGE.secretAccessKey,
});
