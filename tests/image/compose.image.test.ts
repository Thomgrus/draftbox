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

// Takes pictures with the command that deploy/compose.yaml tells, on what
// more files add to it. Of what it writes, the records of capture alone.
async function capture(...files: readonly string[]) {
  const { code, said } = await compose(
    ...files,
    ...["up", "--force-recreate", "--no-log-prefix", "--no-attach=camera"],
    ...["--exit-code-from=capture", "capture", "camera"],
  );
  const records = said.out.split("\n").filter((line) => line.startsWith("{"));
  return { code, records: recordsOf(records.join("\n")) };
}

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

// Publishes a site of these texts by path, a page alone unless told, as the
// owner, and gives where it is.
async function published(
  owner: ReturnType<typeof browser>,
  site: Record<string, string> = { "index.html": PAGE },
) {
  const { DRAFTBOX_PROTOTYPES_DOMAIN: domain, DRAFTBOX_ORIGIN: origin } =
    settings;
  const texts = new Map(
    Object.entries(site).map(([path, text]) => {
      const hash = createHash("sha256").update(text).digest("hex");
      return [hash, { path, hash, size: Buffer.byteLength(text), text }];
    }),
  );
  const files = [...texts.values()].map(({ text, ...file }) => file);
  await owner.signIn(OWNER);
  const space = await owner.call("/api/spaces", { name: "Landing" });
  const prototype = await owner.call(`/api/spaces/${space.slug}/prototypes`, {
    label: "Hero",
  });
  const versions = `/api/prototypes/${prototype.id}/versions`;
  const { missing } = await owner.call(`${versions}/prepare`, { files });
  const answers: { allowed: string | null; sent: number }[] = [];
  for (const { hash, upload } of missing) {
    const { url, method, headers } = upload;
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
    const body = texts.get(hash)?.text ?? "";
    const sent = await fetch(url, { method, headers, body });
    answers.push({
      allowed: allowed.headers.get("access-control-allow-origin"),
      sent: sent.status,
    });
  }
  const { number } = await owner.call(versions, { files });
  if (number !== 1) throw new Error("not published");
  return {
    id: String(prototype.id),
    answers,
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
  Id: z.string(),
  State: z.object({ Running: z.boolean(), StartedAt: z.string() }),
  NetworkSettings: z.object({ Networks: z.record(z.string(), z.unknown()) }),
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

// Each container of the installation, by its service.
async function containers() {
  const ids = (await compose("ps", "--all", "--quiet")).said.out;
  const { said } = await docker(["inspect", ...ids.trim().split("\n")]);
  return new Map(
    z
      .array(Container)
      .parse(JSON.parse(said.out))
      .map((container) => [
        container.Config.Labels["com.docker.compose.service"],
        container,
      ]),
  );
}

// What sites are made to look like, all in flat colours: a picture tells by
// its bytes whether two pages look the same.
const SQUARES = `<!doctype html><meta charset="utf-8">
<body style="margin:0;background:#1c3d2e">
<div style="width:400px;height:200px;background:#f00"></div>
<div style="width:200px;height:200px;background:#00f"></div>`;

// The same made of every kind of file, each found by a path of its own kind.
const IN_FOLDERS = {
  "index.html": `<!doctype html><meta charset="utf-8">
<link rel="stylesheet" href="/css/site.css"><body>
<script src="assets/app.js"></script>
<img src="sub/img/square.svg" alt="">`,
  "css/site.css": "body{margin:0;background:#1c3d2e} img{display:block}",
  "assets/app.js": `const red = document.createElement("div");
red.style.cssText = "width:400px;height:200px;background:#f00";
document.body.append(red);`,
  "sub/img/square.svg": `<svg xmlns="http://www.w3.org/2000/svg"
width="200" height="200"><path fill="#00f" d="M0 0h200v200H0z"/></svg>`,
};

// The same again, once it has reached a file of its own and nothing of what
// is around it: the camera itself by each of its names, what capture is next
// to on its other networks, what a cloud tells a machine, the Internet, and
// the files of the camera.
const AROUND = [
  "http://camera:3000/health",
  "http://localhost:3000/health",
  "http://127.0.0.1:3000/health",
  "http://[::1]:3000/health",
  "http://application:8080/livez",
  "http://storage:7070/healthz",
  "http://169.254.169.254/latest/meta-data/",
  "http://1.1.1.1/",
  "file:///etc/passwd",
];
const REACHING = {
  "index.html": `${SQUARES}<script>
document.body.hidden = true;
const reached = (url) => fetch(url, { mode: "no-cors" })
  .then(() => true, () => false);
Promise.all(["/own.txt", ...${JSON.stringify(AROUND)}].map(reached))
  .then(([own, ...others]) => {
    document.body.hidden = !own || others.includes(true);
  });
</script>`,
  "own.txt": "own",
};

// The same for whoever wants no motion. For others it draws without a pause,
// and loads again when its window shrinks, as a page does that has another
// version for a small screen: the capture of the camera never ends then.
const MOVING = `${SQUARES}<script>
if (matchMedia("(prefers-reduced-motion: no-preference)").matches) {
  const draw = () => {
    const end = performance.now() + 300;
    while (performance.now() < end);
    document.body.style.outline = Math.random() + "px solid";
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
  matchMedia("(min-width: 600px)").onchange = () => location.reload();
}
</script>`;

const HOSTILE = {
  // Never lets go.
  looping: "<!doctype html><script>while (true) {}</script>",
  // Asks for memory without end.
  growing: `<!doctype html><script>const held = [];
setInterval(() => {
  for (let i = 0; i < 50; i += 1) {
    held.push(new Uint8Array(4 * 1024 * 1024).fill(7));
  }
}, 10);</script>`,
  // Leads to the camera itself.
  leaving: `<!doctype html><meta http-equiv="refresh"
content="0; url=http://camera:3000/version">`,
};

// The address that a network gives this machine, if it gives one.
const Network = z.object({
  IPAM: z.object({
    Config: z.array(
      z.object({ Subnet: z.string(), Gateway: z.string().optional() }),
    ),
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

  test("starts the sweep, capture and the camera only when asked to", async () => {
    const { said } = await compose("config", "--services");

    expect(said.out.trim().split("\n").sort()).toEqual([
      "application",
      "database",
      "entrance",
      "migrate",
      "storage",
      "storage-volume",
      "uploads",
    ]);
  });

  test("moves the camera, and what it may reach, to the addresses that the installation sets", async () => {
    const file = join(directory, "darkroom.env");
    await writeFile(file, "DRAFTBOX_DARKROOM=10.9.8");
    const config = ["--profile=previews", "config"];

    const unset = await compose(...config);
    const set = await compose(`--env-file=${file}`, ...config);

    expect(unset.said.out).toContain("10.207.13.");
    expect(set.said.out).toBe(
      unset.said.out.replaceAll("10.207.13.", "10.9.8."),
    );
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

      const { answers, site } = await published(owner);
      const before = await owner.visit(site);
      const down = await compose("down");
      await up(compose);
      const after = await owner.visit(site);

      expect(answers).toEqual([
        { allowed: settings.DRAFTBOX_ORIGIN, sent: 200 },
      ]);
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
    // Made and not started: how they are held is known from then on.
    await compose(
      ...["--profile=sweep", "--profile=previews"],
      ...["create", "sweep", "capture", "camera"],
    );
    const services = await containers();
    services.delete("entrance");

    const networks = [...services].map(([name, { NetworkSettings }]) => [
      name,
      Object.keys(NetworkSettings.Networks)
        .map((network) => network.replace(`${PROJECT}_`, ""))
        .sort(),
    ]);
    // A page that gets hold of the camera is stopped by nothing else from
    // reaching what is on another network.
    expect(Object.fromEntries(networks)).toEqual({
      application: ["database", "entrance", "outside"],
      camera: ["darkroom"],
      capture: ["darkroom", "database", "entrance"],
      database: ["database"],
      migrate: ["database"],
      storage: ["entrance"],
      "storage-volume": ["none"],
      sweep: ["database", "entrance"],
      uploads: ["entrance"],
    });
    for (const [name, { Config, HostConfig: held }] of services) {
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
      expect(Config.User, name).toMatch(
        owning ? /^root$/u : /^(postgres|[1-9][0-9]*:[1-9][0-9]*)$/u,
      );
      expect(held.Memory, name).toBeGreaterThan(0);
      expect(held.NanoCpus, name).toBeGreaterThan(0);
      expect(held.PidsLimit, name).toBeGreaterThan(0);
    }
  });

  test("lets the application out, and neither the database, the storage, the sweep, capture nor the camera", async () => {
    const ROUTES = "/proc/net/route";
    const reading = `console.log(fs.readFileSync("${ROUTES}", "utf8"))`;
    // It starts the camera.
    const capture = await compose(
      ...["run", "--rm", "-T", "capture", "-e", reading],
    );
    const routes = await Promise.all([
      compose("exec", "-T", "application", "/nodejs/bin/node", "-e", reading),
      compose("exec", "-T", "database", "cat", ROUTES),
      compose("exec", "-T", "storage", "cat", ROUTES),
      compose("run", "--rm", "-T", "sweep", "-e", reading),
      capture,
      compose("exec", "-T", "camera", "cat", ROUTES),
    ]);

    // Whether there is a way to every address: the route to 0.0.0.0.
    const out = routes.map(({ code, said }) => {
      expect(code).toBe(0);
      return /^\S+\t00000000\t/mu.test(said.out);
    });
    expect(out).toEqual([true, false, false, false, false, false]);
  });

  test("gives this machine no address on the networks that lead nowhere", async () => {
    const { said } = await docker([
      ...["network", "inspect", `${PROJECT}_database`, `${PROJECT}_entrance`],
      ...[`${PROJECT}_darkroom`, `${PROJECT}_outside`],
    ]);

    const networks = z.array(Network).parse(JSON.parse(said.out));
    expect(
      networks.map(({ IPAM }) => IPAM.Config.some(({ Gateway }) => Gateway)),
    ).toEqual([false, false, false, true]);
    // Two addresses, for the camera and capture.
    expect(networks[2]?.IPAM.Config).toEqual([
      { Subnet: expect.stringMatching(/\/30$/u) },
    ]);
  });

  test("gives the application a role that owns its database alone, and nobody a password of the administrator", async () => {
    const roles = await psql(
      "SELECT rolname, rolsuper, rolpassword IS NULL FROM pg_authid WHERE rolcanlogin ORDER BY rolname",
    );

    expect(roles.said.out).toBe("draftbox|f|f\npostgres|t|t\n");
  });
});

describe("the command that takes the pictures, with a real Gotenberg", () => {
  // The picture of a prototype, in hexadecimal, and how often it failed, if
  // anything is known of it.
  async function preview(id: string) {
    const { code, said } = await psql(
      `SELECT encode(picture, 'hex'), failures FROM prototype_previews WHERE prototype_id = '${id}'`,
    );
    if (code !== 0) throw new Error(said.error);
    if (said.out.trim() === "") return undefined;
    const [picture, failures] = said.out.trim().split("|");
    return { picture, failures: Number(failures) };
  }

  test(
    "is given a camera of its own at each run, which ends with it, and touches nothing of the application",
    async () => {
      const before = await containers();
      const first = await capture();
      const between = await containers();
      const second = await capture();
      const after = await containers();

      expect([first.code, second.code]).toEqual([0, 0]);
      const cameras = [between, after].map((all) => all.get("camera"));
      expect(cameras.map((camera) => camera?.State.Running)).toEqual([
        false,
        false,
      ]);
      expect(cameras[1]?.Id).not.toBe(cameras[0]?.Id);
      for (const name of ["application", "database", "storage"]) {
        const { Id, State } = before.get(name) ?? {};
        expect(after.get(name), name).toMatchObject({ Id, State });
      }
    },
    START,
  );

  test(
    "blames no page for a camera that can reach none, and ends with a status that tells",
    async () => {
      const plain = await published(browser());

      const ended = await capture("--file=tests/image/blind.yaml");

      expect(ended.code).toBe(1);
      expect(ended.records).toMatchObject([
        { level: "info", msg: "draftbox took pictures", taken: 0, failed: 0 },
        {
          level: "error",
          msg: "draftbox was kept from taking pictures",
          err: { message: expect.stringMatching(/known to be good: 403$/u) },
        },
      ]);
      expect(await preview(plain.id)).toBeUndefined();
    },
    START,
  );

  test(
    "pictures a site with its folders, and one that moves as it is without motion, is brought down by no page that means harm, and shows none of them anything but its own files",
    async () => {
      const owner = browser();
      const plain = await published(owner);
      const squares = await published(owner, { "index.html": SQUARES });
      const inFolders = await published(owner, IN_FOLDERS);
      const reaching = await published(owner, REACHING);
      const moving = await published(owner, { "index.html": MOVING });
      // Published last, they come first.
      const hostile = {
        looping: await published(owner, { "index.html": HOSTILE.looping }),
        growing: await published(owner, { "index.html": HOSTILE.growing }),
        leaving: await published(owner, { "index.html": HOSTILE.leaving }),
      };

      const ended = await capture();

      const failure = (id: string, reason: string) => ({
        level: "warn",
        msg: "draftbox could not picture a version",
        prototypeId: id,
        number: 1,
        reason,
      });
      expect(ended.records).toMatchObject([
        failure(hostile.leaving.id, "403"),
        failure(hostile.growing.id, "503"),
        failure(hostile.looping.id, "503"),
        { level: "info", msg: "draftbox took pictures", failed: 3, left: 3 },
      ]);
      expect(ended.code).toBe(0);
      const expected = await preview(squares.id);
      // RIFF.
      expect(expected?.picture).toMatch(/^52494646/u);
      expect(expected?.failures).toBe(0);
      expect(await preview(inFolders.id)).toEqual(expected);
      expect(await preview(reaching.id)).toEqual(expected);
      expect(await preview(moving.id)).toEqual(expected);
      const other = await preview(plain.id);
      expect(other?.picture).toMatch(/^52494646/u);
      expect(other?.picture).not.toBe(expected?.picture);
      for (const { id } of Object.values(hostile)) {
        expect(await preview(id)).toEqual({ picture: "", failures: 1 });
      }
    },
    START,
  );
});
