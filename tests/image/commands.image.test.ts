import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  inject,
  onTestFinished,
  test,
} from "vitest";
import { z } from "zod";
import { certificate, startProvider } from "../adapters/oidc/provider.ts";
import { freshDatabase, schemaTables } from "../adapters/postgres/fresh.ts";
import { APP, environment, recordsOf } from "../composition/installation.ts";
import { otlpReceiver, sendingTo } from "../composition/otlp-receiver.ts";
import { freePort, temporaryDirectory } from "../run-resources.ts";

// What the image tells of how it runs.
const ImageConfig = z.object({
  Env: z.array(z.string()),
  ExposedPorts: z.record(z.string(), z.object({})),
});

// What mise run image builds.
const IMAGE = "draftbox:local";

// Where the image finds the certificate of the identity provider of the
// run, which it is given to trust.
const TRUSTED = "/etc/draftbox/provider.pem";

// How an installation runs a command of the image: on the network of this
// machine, where the services of the run listen, as the user of the image,
// on a file system it cannot write, with no capability.
const CONFINED = [
  "--network=host",
  "--read-only",
  "--cap-drop=ALL",
  "--security-opt=no-new-privileges",
];

const PRELOAD = ["--import", "./dist/composition/telemetry.js"];

let world: Awaited<ReturnType<typeof startProvider>>;
let directory: string;
let trusted: string;

beforeAll(async () => {
  world = await startProvider();
  directory = await temporaryDirectory("draftbox-image-");
  trusted = join(directory, "provider.pem");
  await writeFile(trusted, (await certificate()).cert);
});

afterAll(async () => {
  await world.stop();
  await rm(directory, { recursive: true, force: true });
});

// What docker says and the status it ends with. The values of env reach
// it by name alone, never on its command line.
async function docker(
  args: readonly string[],
  env: Record<string, string> = {},
) {
  const child = spawn("docker", args, {
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const said = { out: "", error: "" };
  child.stdout.on("data", (chunk) => {
    said.out += chunk;
  });
  child.stderr.on("data", (chunk) => {
    said.error += chunk;
  });
  const [code] = await once(child, "close");
  return { code, said };
}

const passing = (env: Record<string, string>) =>
  Object.keys(env).map((name) => `--env=${name}`);

// Runs a command of the image to its end: what follows node.
function run(command: readonly string[], env: Record<string, string> = {}) {
  return docker(
    ["run", "--rm", ...CONFINED, ...passing(env), IMAGE, ...command],
    env,
  );
}

// A database of its own for the test, with nothing in it.
async function fresh() {
  const database = await freshDatabase(inject("databaseUrl"));
  onTestFinished(() => database.close());
  return database;
}

async function migrated() {
  const database = await fresh();
  const ended = await run(["dist/composition/migrate.js"], {
    DATABASE_URL: database.url,
  });
  if (ended.code !== 0) throw new Error(`not migrated: ${ended.said.out}`);
  return database;
}

// What an installation sets for the sweep or the rule of the storage.
async function storage() {
  const all = await environment("https://unused.example");
  return Object.fromEntries(
    Object.entries(all).filter(([name]) => name.includes("_STORAGE_")),
  );
}

describe("the image", () => {
  test("runs the Node of mise.toml, as a user that is not root, with no shell", async () => {
    const tools = await readFile("mise.toml", "utf8");
    const node = /^node = "([^"]+)"$/mu.exec(tools)?.[1];
    const inspected = await docker([
      "image",
      "inspect",
      "--format={{json .Config.User}}",
      IMAGE,
    ]);

    const version = await run(["--version"]);
    const shell = await docker([
      "run",
      "--rm",
      "--entrypoint=/bin/sh",
      IMAGE,
      "-c",
      "true",
    ]);

    expect(version).toMatchObject({ code: 0, said: { out: `v${node}\n` } });
    const user = z.string().parse(JSON.parse(inspected.said.out));
    expect(user).toMatch(/^[1-9][0-9]*:[1-9][0-9]*$/u);
    expect(shell.code).toBe(127);
  });

  test("migrates a database, then leaves it as it is, and ends", async () => {
    const database = await fresh();
    const env = { DATABASE_URL: database.url };

    const first = await run(["dist/composition/migrate.js"], env);
    const again = await run(["dist/composition/migrate.js"], env);

    for (const ended of [first, again]) {
      expect(ended).toMatchObject({ code: 0, said: { error: "" } });
      expect(recordsOf(ended.said.out)).toMatchObject([
        { level: "info", msg: "draftbox migrated" },
      ]);
    }
    expect(await database.tables()).toEqual(schemaTables());
  });

  test("fails to migrate a database that does not answer, with a status that tells", async () => {
    const nowhere = `postgres://postgres:postgres@127.0.0.1:${await freePort()}/postgres`;

    const ended = await run(["dist/composition/migrate.js"], {
      DATABASE_URL: nowhere,
    });

    expect(ended).toMatchObject({ code: 1, said: { error: "" } });
    expect(recordsOf(ended.said.out)).toMatchObject([
      { level: "fatal", msg: "draftbox cannot migrate" },
    ]);
  });

  test("answers by default from outside the container at the port it exposes, says that it can serve, shows a page, and stops when told", async () => {
    const database = await migrated();
    const env = {
      ...(await environment(world.issuer)),
      DATABASE_URL: database.url,
      NODE_EXTRA_CA_CERTS: TRUSTED,
    };
    const config = ImageConfig.parse(
      JSON.parse(
        (await docker(["image", "inspect", "--format={{json .Config}}", IMAGE]))
          .said.out,
      ),
    );
    // Where the image says that it listens, and an address of this machine
    // that is not its loopback: one that only it reached would not do.
    const port = config.Env.find((each) => each.startsWith("PORT="))?.slice(5);
    const outside = Object.values(networkInterfaces())
      .flat()
      .find((each) => each?.family === "IPv4" && !each.internal)?.address;
    if (outside === undefined) throw new Error("no address but loopback");
    const name = `draftbox-${randomUUID()}`;
    onTestFinished(async () => {
      await docker(["rm", "--force", name]);
    });

    const started = await docker(
      [
        "run",
        "--detach",
        `--name=${name}`,
        ...CONFINED,
        `--mount=type=bind,source=${trusted},target=${TRUSTED},readonly`,
        ...passing(env),
        IMAGE,
      ],
      env,
    );
    expect(started.code).toBe(0);
    // Its status, its type and what it holds.
    const ask = (path: string) =>
      new Promise<{
        status: number | undefined;
        type: string | undefined;
        body: string;
      }>((resolve, reject) => {
        request(
          {
            host: outside,
            port,
            path,
            headers: { host: new URL(APP).host },
          },
          (response) => {
            let body = "";
            response.setEncoding("utf8");
            response.on("data", (chunk: string) => {
              body += chunk;
            });
            response.on("end", () =>
              resolve({
                status: response.statusCode,
                type: response.headers["content-type"],
                body,
              }),
            );
          },
        )
          .on("error", reject)
          .end();
      });
    let live: Awaited<ReturnType<typeof ask>> | undefined;
    for (let tries = 0; live === undefined && tries < 100; tries += 1) {
      live = await ask("/livez").catch(() => delay(200).then(() => undefined));
    }
    const ready = await ask("/readyz");
    const page = await ask("/");
    // The styles that the page loads, which the image holds too.
    const styles = /href="(\/assets\/[^"]+\.css)"/u.exec(page.body)?.[1];
    const loaded = await ask(styles ?? "/assets/none.css");
    const stopped = await docker(["stop", "--time=30", name]);
    const status = await docker(["wait", name]);
    const logs = await docker(["logs", name]);

    expect(config.ExposedPorts).toEqual({ [`${port}/tcp`]: {} });
    expect(live?.status).toBe(200);
    expect(ready.status).toBe(200);
    expect(page).toMatchObject({ status: 200, type: /^text\/html/u });
    expect(loaded).toMatchObject({ status: 200, type: /^text\/css/u });
    expect(stopped.code).toBe(0);
    // Not killed at the end of the wait: it stopped on the signal.
    expect(status.said.out).toBe("0\n");
    expect(logs.said.error).toBe("");
    expect(recordsOf(logs.said.out)).toContainEqual(
      expect.objectContaining({ level: "info", msg: "draftbox answers" }),
    );
  });

  test("sweeps with the preload of its telemetry, sends it, and ends", async () => {
    const database = await migrated();
    const receiver = await otlpReceiver();
    const env = {
      ...(await storage()),
      ...sendingTo(receiver),
      DATABASE_URL: database.url,
    };

    const ended = await run([...PRELOAD, "dist/composition/sweep.js"], env);

    expect(ended).toMatchObject({ code: 0, said: { error: "" } });
    expect(recordsOf(ended.said.out)).toMatchObject([
      { level: "info", msg: "draftbox swept" },
    ]);
    expect(receiver.logs()).toContainEqual(
      expect.objectContaining({
        service: "draftbox-sweep",
        body: "draftbox swept",
      }),
    );
  });

  test("lets the pages send files to the storage, and ends", async () => {
    const env = { ...(await storage()), DRAFTBOX_ORIGIN: APP };

    const ended = await run(["dist/composition/allow-uploads.js"], env);

    expect(ended).toMatchObject({ code: 0, said: { error: "" } });
    expect(recordsOf(ended.said.out)).toMatchObject([
      { level: "info", msg: "draftbox lets its pages send files" },
    ]);
  });
});
