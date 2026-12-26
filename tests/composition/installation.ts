import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { connect, createServer, type Socket } from "node:net";
import { fileURLToPath } from "node:url";
import { AwsClient } from "aws4fetch";
import { inject } from "vitest";
import { BACK, CLIENT } from "../adapters/oidc/provider.ts";

export const APP = new URL(BACK).origin;
export const PROTOTYPES = "prototypes.example";
export const OWNER = "owner@example.com";

// What an installation sets to run the application on the database and
// the storage of this run, in a bucket of its own, and to sign in with the
// provider that goes by issuer.
export async function environment(issuer: string) {
  const storage = inject("storage");
  const bucket = `draftbox-${randomUUID()}`;
  const root = new AwsClient({ ...storage, service: "s3" });
  const made = await root.fetch(`${storage.endpoint}/${bucket}`, {
    method: "PUT",
  });
  if (!made.ok) throw new Error(`bucket not made: ${made.status}`);
  return {
    DRAFTBOX_ORIGIN: APP,
    DRAFTBOX_PROTOTYPES_DOMAIN: PROTOTYPES,
    DRAFTBOX_CREATORS: OWNER,
    DATABASE_URL: inject("databaseUrl"),
    DRAFTBOX_STORAGE_ENDPOINT: storage.endpoint,
    DRAFTBOX_STORAGE_REGION: storage.region,
    DRAFTBOX_STORAGE_BUCKET: bucket,
    DRAFTBOX_STORAGE_ACCESS_KEY_ID: storage.accessKeyId,
    DRAFTBOX_STORAGE_SECRET_ACCESS_KEY: storage.secretAccessKey,
    DRAFTBOX_OIDC_ISSUER: issuer,
    DRAFTBOX_OIDC_CLIENT_ID: CLIENT.id,
    DRAFTBOX_OIDC_CLIENT_SECRET: CLIENT.secret,
  };
}

// The records of what a process wrote on its standard output, a JSON line
// for each.
export function recordsOf(out: string): unknown[] {
  return out
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line));
}

// What an installation gives node before the command of the application
// or of the sweep: the preload of their telemetry.
export const PRELOAD = ["--import", "./dist/composition/telemetry.js"];

// A module that a process loads first, through NODE_OPTIONS, to write down
// each module it loads.
export const LOADED = fileURLToPath(new URL("loaded.ts", import.meta.url));

// A module that a process loads first, through NODE_OPTIONS, to reject a
// promise that nothing awaits.
export const UNHANDLED = fileURLToPath(
  new URL("unhandled.ts", import.meta.url),
);

// Passes connections on to the database at an address until it is
// silenced: then it cuts those it passes on, and takes new ones without a
// word.
export async function relay(database: URL) {
  const sockets = new Set<Socket>();
  const keep = (socket: Socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    socket.on("error", () => {});
  };
  let silent = false;
  const server = createServer((client) => {
    keep(client);
    if (silent) return;
    const upstream = connect(Number(database.port), database.hostname);
    keep(upstream);
    client.pipe(upstream).pipe(client);
    client.once("close", () => upstream.destroy());
    upstream.once("close", () => client.destroy());
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error();
  const url = new URL(database);
  url.hostname = "127.0.0.1";
  url.port = String(address.port);
  const cut = () => {
    for (const socket of sockets) socket.destroy();
  };
  return {
    url: url.href,
    silence() {
      silent = true;
      cut();
    },
    close() {
      server.close();
      cut();
    },
  };
}
