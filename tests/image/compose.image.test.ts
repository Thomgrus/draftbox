import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile, rm, writeFile } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { type RequestOptions, request } from "node:https";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { parseEnv } from "node:util";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { z } from "zod";
import { certificateFor, signInAt } from "../adapters/oidc/provider.ts";
import { recordsOf } from "../composition/installation.ts";
import { freePort, temporaryDirectory } from "../run-resources.ts";
import { docker } from "./docker.ts";

const PROJECT = `draftbox-${randomUUID()}`;
const OWNER = "owner@example.com";
const PAGE = "<h1>Hero</h1>";
const BYTES = new TextEncoder().encode(PAGE);
const page = {
  path: "index.html",
  hash: createHash("sha256").update(BYTES).digest("hex"),
  size: BYTES.length,
};

// The longest that a start may take on a busy machine, in milliseconds.
const START = 240_000;

// What the installation sets, by the names of deploy/.env.example, with the
// entrance and the identity provider at ports of this machine.
const settingsAt = (port: number, identity: number) => ({
  DRAFTBOX_ORIGIN: `https://draftbox.localhost:${port}`,
  DRAFTBOX_PROTOTYPES_DOMAIN: "prototypes.localhost",
  DRAFTBOX_STORAGE_ENDPOINT: `https://files.localhost:${port}`,
  DRAFTBOX_CREATORS: OWNER,
  DRAFTBOX_OIDC_ISSUER: `https://identity.localhost:${identity}`,
  DRAFTBOX_OIDC_CLIENT_ID: "draftbox",
  // With what Compose takes for a variable where nothing quotes it.
  DRAFTBOX_OIDC_CLIENT_SECRET: "draftbox$secret",
  DRAFTBOX_DATABASE_PASSWORD: randomUUID(),
  DRAFTBOX_STORAGE_SECRET_ACCESS_KEY: randomUUID(),
});

const EXAMPLE = "deploy/.env.example";

let directory: string;
let settings: ReturnType<typeof settingsAt>;

// Runs a command of Compose on the file that an installation starts, with
// the image it pins, and on what the entrance adds to it.
function composePinned(...command: readonly string[]) {
  return docker([
    "compose",
    `--project-name=${PROJECT}`,
    `--env-file=${join(directory, "settings.env")}`,
    "--file=deploy/compose.yaml",
    "--file=tests/image/compose.yaml",
    ...command,
  ]);
}

// The same with the image that mise run image built.
const compose: typeof composePinned = (...command) =>
  composePinned("--file=tests/image/local.yaml", ...command);

async function up(run: typeof composePinned) {
  const { code, said } = await run("up", "--detach", "--wait");
  if (code === 0) return;
  const { out } = (await run("logs", "--no-color")).said;
  throw new Error(`not started: ${said.error}${out}`);
}

// deploy/.env.example, filled in as someone does: between the quotes where
// it has some.
async function filled(values: Record<string, string>) {
  const example = await readFile(EXAMPLE, "utf8");
  return example.replaceAll(
    /^([A-Z_]+)=('?).*\2$/gmu,
    (_, name: string, quote: string) =>
      `${name}=${quote}${values[name] ?? ""}${quote}`,
  );
}

beforeAll(async () => {
  directory = await temporaryDirectory("draftbox-compose-");
  const { cert, key } = await certificateFor([
    { type: 2, value: "draftbox.localhost" },
    { type: 2, value: "*.prototypes.localhost" },
    { type: 2, value: "files.localhost" },
    { type: 2, value: "identity.localhost" },
  ]);
  const port = await freePort();
  const identity = await freePort();
  settings = settingsAt(port, identity);
  const files = {
    cert: join(directory, "cert.pem"),
    key: join(directory, "key.pem"),
  };
  await writeFile(files.cert, cert);
  await writeFile(files.key, key);
  await writeFile(
    join(directory, "settings.env"),
    [
      await filled(settings),
      `ENTRANCE_CERT=${files.cert}`,
      `ENTRANCE_KEY=${files.key}`,
      `ENTRANCE_PORT=${port}`,
      `IDENTITY_PORT=${identity}`,
    ].join("\n"),
  );
  // First as deploy/compose.yaml has it, then on the image of the run, as an
  // installation moves to a newer one.
  await up(composePinned);
  await up(compose);
}, START);

afterAll(async () => {
  await compose("--profile=*", "down", "--volumes", "--timeout=5");
  await rm(directory, { recursive: true, force: true });
}, START);

// What a browser says when someone goes to an address, which fetch lets
// nobody say.
const VISIT = { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };

// Sends one request, and follows nothing.
async function send(
  url: string,
  { body, ...options }: RequestOptions & { body?: string },
) {
  const sending = request(url, options);
  sending.end(body);
  const [answer]: IncomingMessage[] = await once(sending, "response");
  if (answer === undefined) throw new Error("no answer");
  const { statusCode: status, headers } = answer;
  return { status, headers, body: await text(answer) };
}

// A browser that keeps the cookies of each host.
function browser() {
  const cookies = new Map<string, Map<string, string>>();
  async function ask(url: string, options: Parameters<typeof send>[1] = {}) {
    const { host } = new URL(url);
    const kept = cookies.get(host) ?? new Map<string, string>();
    cookies.set(host, kept);
    const cookie = [...kept].map((pair) => pair.join("=")).join("; ");
    const answer = await send(url, {
      ...options,
      headers: { ...VISIT, ...options.headers, cookie },
    });
    for (const set of answer.headers["set-cookie"] ?? []) {
      const pair = set.split(";", 1).join("");
      const cut = pair.indexOf("=");
      kept.set(pair.slice(0, cut), pair.slice(cut + 1));
    }
    const { location } = answer.headers;
    return {
      ...answer,
      next: location === undefined ? undefined : new URL(location, url).href,
    };
  }
  return {
    async signIn(email: string) {
      const { DRAFTBOX_ORIGIN: origin, DRAFTBOX_OIDC_ISSUER: issuer } =
        settings;
      const back = `${origin}/sign-in/callback`;
      const { next = "" } = await ask(`${origin}/sign-in`);
      await ask(`${back}?${await signInAt({ issuer, back }, next, email)}`);
    },
    // Asks the API, as a page of the application does.
    async call(path: string, body: unknown) {
      const { DRAFTBOX_ORIGIN: origin } = settings;
      const answer = await ask(`${origin}${path}`, {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      return JSON.parse(answer.body);
    },
    // Goes to an address, and wherever it is sent from there.
    async visit(url: string) {
      let at = url;
      for (let steps = 0; steps < 10; steps += 1) {
        const { next, status, body } = await ask(at);
        if (next === undefined) return { status, body };
        at = next;
      }
      throw new Error(`still sent on: ${at}`);
    },
  };
}

// Publishes a page, as the owner, and gives where it is.
async function published(owner: ReturnType<typeof browser>) {
  const { DRAFTBOX_PROTOTYPES_DOMAIN: domain, DRAFTBOX_ORIGIN: origin } =
    settings;
  await owner.signIn(OWNER);
  const space = await owner.call("/api/spaces", { name: "Landing" });
  const prototype = await owner.call(`/api/spaces/${space.slug}/prototypes`, {
    label: "Hero",
  });
  const versions = `/api/prototypes/${prototype.id}/versions`;
  const prepared = await owner.call(`${versions}/prepare`, { files: [page] });
  const { url, method, headers } = prepared.missing[0].upload;
  // What a browser asks before a page sends to another host.
  const allowed = await fetch(url, {
    method: "OPTIONS",
    headers: {
      origin,
      "access-control-request-method": method,
      "access-control-request-headers": Object.keys(headers)
        .map((name) => name.toLowerCase())
        .sort()
        .join(","),
    },
  });
  const sent = await fetch(url, { method, headers, body: BYTES });
  await owner.call(versions, { files: [page] });
  return {
    allowed: allowed.headers.get("access-control-allow-origin"),
    sent: sent.status,
    site: `https://${prototype.id}.${domain}:${new URL(origin).port}/`,
  };
}

const psql = (command: string) =>
  compose(
    ...["exec", "--no-TTY", "database", "psql", "--username=postgres"],
    ...["--dbname=draftbox", "--no-align", "--tuples-only"],
    `--command=${command}`,
  );

// What Docker tells of a container that concerns how it is held.
const Container = z.object({
  Config: z.object({
    User: z.string(),
    Labels: z.object({ "com.docker.compose.service": z.string() }),
  }),
  HostConfig: z.object({
    ReadonlyRootfs: z.boolean(),
    Privileged: z.boolean(),
    CapAdd: z.array(z.string()).nullable(),
    CapDrop: z.array(z.string()).nullable(),
    SecurityOpt: z.array(z.string()).nullable(),
    Memory: z.number(),
    NanoCpus: z.number(),
    PidsLimit: z.number().nullable(),
    PortBindings: z.record(z.string(), z.unknown()).nullable(),
    LogConfig: z.object({ Config: z.record(z.string(), z.string()) }),
  }),
});

// The address that a network gives this machine, if it gives one.
const Network = z.object({
  IPAM: z.object({
    Config: z.array(z.object({ Gateway: z.string().optional() })),
  }),
});

describe("deploy/compose.yaml", () => {
  test("starts with what .env.example names, and tells which one is missing", async () => {
    const example = parseEnv(await readFile(EXAMPLE, "utf8"));
    const file = join(directory, "missing.env");
    const starting = async (values: Record<string, string>) => {
      await writeFile(file, await filled(values));
      return docker([
        ...["compose", `--env-file=${file}`, "--file=deploy/compose.yaml"],
        ...["--profile=*", "config", "--images"],
      ]);
    };

    expect(Object.keys(example).sort()).toEqual(Object.keys(settings).sort());
    const whole = await starting(settings);
    expect(whole.code).toBe(0);
    for (const image of whole.said.out.trim().split("\n")) {
      expect(image).toMatch(/@sha256:[0-9a-f]{64}$/u);
    }
    for (const name of Object.keys(settings)) {
      const refused = await starting({ ...settings, [name]: "" });
      expect(refused.code).not.toBe(0);
      expect(refused.said.error).toContain(`${name} is missing a value`);
    }
  });

  test("gives the application a secret whole, whatever it holds", async () => {
    const reading = "console.log(process.env.DRAFTBOX_OIDC_CLIENT_SECRET)";

    const { said } = await compose(
      ...["exec", "--no-TTY", "application", "/nodejs/bin/node"],
      ...["--eval", reading],
    );

    expect(said.out).toBe(`${settings.DRAFTBOX_OIDC_CLIENT_SECRET}\n`);
  });

  test("gives the application what the installation says about privacy, line by line, and nothing of it when it says nothing", async () => {
    const said = {
      DRAFTBOX_PUBLISHER: "Ada Example",
      DRAFTBOX_CONTACT: "privacy@example.com",
      DRAFTBOX_PRIVACY_EN: "One.\n\nTwo.",
      DRAFTBOX_PRIVACY_FR: "Un.\n\nDeux, d’Ada.",
    };
    const file = join(directory, "privacy.env");
    await writeFile(
      file,
      [
        await readFile(join(directory, "settings.env"), "utf8"),
        ...Object.entries(said).map(([name, value]) => `${name}='${value}'`),
      ].join("\n"),
    );
    const names = JSON.stringify(Object.keys(said));
    const reading = `console.log(JSON.stringify(Object.fromEntries(${names}.map((name) => [name, process.env[name]]))))`;
    const run = ["run", "--rm", "--no-TTY", "--no-deps", "application"];

    const whole = await compose(`--env-file=${file}`, ...run, "-e", reading);
    const none = await compose(...run, "-e", reading);

    expect(JSON.parse(whole.said.out)).toEqual(said);
    expect(JSON.parse(none.said.out)).toEqual({});
  });

  test(
    "publishes a version through the entrance, which passes no request of the application on to the storage, and still serves it once everything was taken down and started again",
    async () => {
      const owner = browser();

      const { allowed, sent, site } = await published(owner);
      const before = await owner.visit(site);
      const down = await compose("down");
      await up(compose);
      const after = await owner.visit(site);

      expect(allowed).toBe(settings.DRAFTBOX_ORIGIN);
      expect(sent).toBe(200);
      expect(before).toEqual({ status: 200, body: PAGE });
      expect(down.code).toBe(0);
      expect(after).toEqual({ status: 200, body: PAGE });
    },
    START,
  );

  test("sweeps the storage and the database, and ends", async () => {
    const deleted = await psql(
      "INSERT INTO deleted_prototypes VALUES ('sweptaaaaaaa', now() - interval '1 day')",
    );
    expect(deleted.code).toBe(0);

    const ended = await compose("run", "--rm", "--no-TTY", "sweep");

    expect(ended.code).toBe(0);
    expect(recordsOf(ended.said.out)).toMatchObject([
      { level: "info", msg: "draftbox swept", prototypes: 1 },
    ]);
  });

  test("holds each container to what it needs", async () => {
    // Made and not started: how it is held is known from then on.
    await compose("--profile=sweep", "create", "sweep");
    const ids = (await compose("ps", "--all", "--quiet")).said.out;
    const { said } = await docker(["inspect", ...ids.trim().split("\n")]);
    const services = new Map(
      z
        .array(Container)
        .parse(JSON.parse(said.out))
        .map(({ Config, HostConfig }) => [
          Config.Labels["com.docker.compose.service"],
          { user: Config.User, ...HostConfig },
        ]),
    );
    services.delete("entrance");

    expect([...services.keys()].sort()).toEqual([
      "application",
      "database",
      "migrate",
      "storage",
      "storage-volume",
      "sweep",
      "uploads",
    ]);
    for (const [name, held] of services) {
      const owning = name === "storage-volume";
      expect(held, name).toMatchObject({
        ReadonlyRootfs: true,
        Privileged: false,
        CapDrop: ["ALL"],
        CapAdd: owning ? [expect.stringMatching(/^(CAP_)?CHOWN$/u)] : null,
        SecurityOpt: ["no-new-privileges:true"],
        PortBindings: {},
        LogConfig: { Config: { "max-size": "10m", "max-file": "3" } },
      });
      expect(held.user, name).toMatch(
        owning ? /^root$/u : /^(postgres|[1-9][0-9]*:[1-9][0-9]*)$/u,
      );
      expect(held.Memory, name).toBeGreaterThan(0);
      expect(held.NanoCpus, name).toBeGreaterThan(0);
      expect(held.PidsLimit, name).toBeGreaterThan(0);
    }
  });

  test("lets the application out, and neither the database, the storage nor the sweep", async () => {
    const ROUTES = "/proc/net/route";
    const reading = `console.log(fs.readFileSync("${ROUTES}", "utf8"))`;
    const routes = await Promise.all([
      compose("exec", "-T", "application", "/nodejs/bin/node", "-e", reading),
      compose("exec", "-T", "database", "cat", ROUTES),
      compose("exec", "-T", "storage", "cat", ROUTES),
      compose("run", "--rm", "-T", "sweep", "-e", reading),
    ]);

    // Whether there is a way to every address: the route to 0.0.0.0.
    const out = routes.map(({ code, said }) => {
      expect(code).toBe(0);
      return /^\S+\t00000000\t/mu.test(said.out);
    });
    expect(out).toEqual([true, false, false, false]);
  });

  test("gives this machine no address on the networks that lead nowhere", async () => {
    const { said } = await docker([
      ...["network", "inspect", `${PROJECT}_database`, `${PROJECT}_entrance`],
      `${PROJECT}_outside`,
    ]);

    const gateways = z
      .array(Network)
      .parse(JSON.parse(said.out))
      .map(({ IPAM }) => IPAM.Config.some(({ Gateway }) => Gateway));
    expect(gateways).toEqual([false, false, true]);
  });

  test("gives the application a role that owns its database alone, and nobody a password of the administrator", async () => {
    const roles = await psql(
      "SELECT rolname, rolsuper, rolpassword IS NULL FROM pg_authid WHERE rolcanlogin ORDER BY rolname",
    );

    expect(roles.said.out).toBe("draftbox|f|f\npostgres|t|t\n");
  });
});
