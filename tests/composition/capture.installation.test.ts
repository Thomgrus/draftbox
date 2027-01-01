import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { AwsClient } from "aws4fetch";
import { Pool } from "pg";
import {
  afterAll,
  beforeEach,
  describe,
  expect,
  inject,
  onTestFinished,
  test,
} from "vitest";
import { CameraRefusalError } from "../../src/adapters/gotenberg/camera.ts";
import { StorageUnreachableError } from "../../src/adapters/s3/file-store.ts";
import { captureOnce } from "../../src/composition/assembly.ts";
import { parseCaptureConfig } from "../../src/composition/config.ts";
import { LET_GO } from "../adapters/postgres/fresh.ts";
import { pictureOf } from "../picture.ts";
import { freePort } from "../run-resources.ts";
import { unwrap } from "../unwrap.ts";
import { environment, PRELOAD, recordsOf } from "./installation.ts";
import { otlpReceiver, sendingTo } from "./otlp-receiver.ts";

const pool = new Pool({ connectionString: inject("databaseUrl") });
const root = new AwsClient({ ...inject("storage"), service: "s3" });
const ID = "picturedaaaa";
const PAGE = '<link rel="stylesheet" href="/private-folder/site.css">';
const STYLES = "h1{}";
const picture = pictureOf(7);

beforeEach(() => pool.query("TRUNCATE spaces CASCADE"));
afterAll(async () => {
  await pool.query("TRUNCATE spaces CASCADE");
  await pool.end();
});

// A prototype with a version whose page loads its styles from a folder, in
// a bucket of its own, and what an installation sets to picture it.
async function published({ lacking = false } = {}) {
  const { DATABASE_URL, ...all } = await environment("https://unused.example");
  const storage = Object.fromEntries(
    Object.entries(all).filter(([name]) => name.includes("_STORAGE_")),
  );
  await pool.query(
    "INSERT INTO spaces VALUES ('landingaaaaa', 'Landing', 'owner@example.com', now())",
  );
  await pool.query(
    "INSERT INTO prototypes VALUES ($1, 'landingaaaaa', 'Hero', now())",
    [ID],
  );
  await pool.query(
    "INSERT INTO prototype_versions (prototype_id, number, created_at) VALUES ($1, 1, now())",
    [ID],
  );
  const bucket = `${all.DRAFTBOX_STORAGE_ENDPOINT}/${all.DRAFTBOX_STORAGE_BUCKET}`;
  for (const [path, text] of [
    ["index.html", PAGE],
    ["private-folder/site.css", STYLES],
  ] as const) {
    const hash = createHash("sha256").update(text).digest("hex");
    await pool.query("INSERT INTO version_files VALUES ($1, 1, $2, $3, $4)", [
      ID,
      path,
      hash,
      text.length,
    ]);
    if (lacking) continue;
    const put = await root.fetch(`${bucket}/${ID}/${hash}`, {
      method: "PUT",
      body: text,
    });
    if (!put.ok) throw new Error(`file not put: ${put.status}`);
  }
  return { DATABASE_URL, ...storage };
}

// Something that stands where Gotenberg is: it opens the page it is asked
// for with the styles that the page loads, and answers as it is told: a page
// of the prototype as with status, and that one which is known to be good as
// with known, once until is over. Tells what it found, and where.
async function camera(
  status = 200,
  { known = 200, until = Promise.resolve() } = {},
) {
  const found: string[] = [];
  const opened: string[] = [];
  const server = createServer(async (request, response) => {
    const { method, headers } = request;
    const form = await new Response(request, {
      headers: { "content-type": String(headers["content-type"]) },
    }).formData();
    const url = String(form.get("url"));
    opened.push(`${method} ${url}`);
    const page = await (await fetch(url)).text();
    if (page.includes("<title>draftbox</title>")) {
      response.statusCode = known;
    } else {
      const styles = await fetch(new URL("private-folder/site.css", url));
      found.push(page, `${styles.status} ${await styles.text()}`);
      response.statusCode = status;
    }
    await until;
    response.end(response.statusCode === 200 ? picture : `refused: ${url}`);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  onTestFinished(() => {
    server.closeAllConnections();
    server.close();
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error();
  return { found, opened, origin: `http://127.0.0.1:${address.port}` };
}

async function previews() {
  const { rows } = await pool.query(
    "SELECT prototype_id, number, picture, failures FROM prototype_previews",
  );
  return rows;
}

const PICTURED = {
  prototype_id: ID,
  number: 1,
  picture: Buffer.from(picture),
  failures: 0,
};

// One run in this process, and how many of its connections are left.
async function capturing({
  DATABASE_URL = "",
  ...env
}: Record<string, string>) {
  const url = new URL(DATABASE_URL);
  const name = `capturing-${randomUUID()}`;
  url.searchParams.set("application_name", name);
  const config = parseCaptureConfig({ ...env, DATABASE_URL: url.href });
  const reported: unknown[] = [];
  const captured = await captureOnce(unwrap(config), (error) =>
    reported.push(error),
  );
  const connections = async () =>
    (
      await pool.query(
        "SELECT pid FROM pg_stat_activity WHERE application_name = $1",
        [name],
      )
    ).rows.length;
  await expect.poll(connections, LET_GO).toBe(0);
  expect(reported).toEqual([]);
  return captured;
}

describe("captureOnce", () => {
  test("has the camera open the site, keeps the picture, and answers nowhere any more", async () => {
    const env = await published();
    const { origin, found, opened } = await camera();

    const captured = await capturing({ ...env, DRAFTBOX_CAMERA: origin });

    expect(captured).toEqual({ taken: 1, failed: [], left: 0, failures: [] });
    expect(found).toEqual([PAGE, `200 ${STYLES}`]);
    expect(await previews()).toEqual([PICTURED]);
    const [shown = ""] = opened;
    expect(shown).toMatch(/^POST http:\/\/127\.0\.0\.1:\d+\/$/);
    await expect(fetch(shown.slice("POST ".length))).rejects.toThrow();
  });

  test("tells what the storage failed with, and counts nothing", async () => {
    const env = await published();
    const { origin } = await camera(409);

    const captured = await capturing({
      ...env,
      DRAFTBOX_STORAGE_ENDPOINT: `http://127.0.0.1:${await freePort()}`,
      DRAFTBOX_CAMERA: origin,
    });

    expect(captured).toEqual({
      taken: 0,
      failed: [],
      left: 1,
      failures: [expect.any(StorageUnreachableError)],
    });
    expect(await previews()).toEqual([]);
  });

  test("counts against a version that the storage has not its files", async () => {
    const env = await published({ lacking: true });
    const { origin } = await camera(409);

    const captured = await capturing({ ...env, DRAFTBOX_CAMERA: origin });

    expect(captured).toEqual({
      taken: 0,
      failed: [{ prototypeId: ID, number: 1, reason: "file-missing" }],
      left: 1,
      failures: [],
    });
    expect(await previews()).toMatchObject([{ picture: null, failures: 1 }]);
  });

  test("leaves the pictures to another run that is at it, and shows the camera nothing meanwhile", async () => {
    const env = await published();
    const over = Promise.withResolvers<void>();
    const { origin, opened } = await camera(200, { until: over.promise });
    const all = { ...env, DRAFTBOX_CAMERA: origin };

    const first = capturing(all);
    await expect.poll(() => opened.length, LET_GO).toBe(1);
    expect(await capturing(all)).toBeUndefined();
    const ended = await run(all);
    over.resolve();

    expect(ended).toMatchObject({ code: 0, error: "" });
    expect(ended.records).toMatchObject([
      { level: "info", msg: "draftbox takes pictures already" },
    ]);
    expect(await first).toMatchObject({ taken: 1 });
    expect(opened).toHaveLength(1);
  });

  test("tells of a camera that refuses, and counts nothing", async () => {
    const env = await published();
    const { origin } = await camera(404);

    const captured = await capturing({ ...env, DRAFTBOX_CAMERA: origin });

    expect(captured).toMatchObject({
      left: 1,
      failures: [expect.any(CameraRefusalError)],
    });
    expect(await previews()).toEqual([]);
  });
});

// Runs the command as an installation does, with nothing in its environment
// but what is given, to its end.
async function run(env: Record<string, string | undefined>) {
  const child = spawn(
    process.execPath,
    [...PRELOAD, "dist/composition/capture.js"],
    { env, stdio: ["ignore", "pipe", "pipe"] },
  );
  const said = { out: "", error: "" };
  child.stdout.on("data", (chunk) => {
    said.out += chunk;
  });
  child.stderr.on("data", (chunk) => {
    said.error += chunk;
  });
  const [code, signal] = await once(child, "close");
  return { code, signal, error: said.error, records: recordsOf(said.out) };
}

describe("capture", () => {
  test("takes the pictures that are missing, says so and ends, and sends its telemetry as a service of its own, with no path of a file", async () => {
    const env = await published();
    const { origin } = await camera();
    const receiver = await otlpReceiver();

    const ended = await run({
      ...env,
      ...sendingTo(receiver),
      DRAFTBOX_CAMERA: origin,
    });

    expect(ended).toMatchObject({ code: 0, signal: null, error: "" });
    expect(ended.records).toMatchObject([
      {
        level: "info",
        msg: "draftbox took pictures",
        taken: 1,
        failed: 0,
        left: 0,
      },
    ]);
    expect(await previews()).toEqual([PICTURED]);
    const spans = receiver.spans();
    expect(new Set(spans.map((span) => span.service))).toEqual(
      new Set(["draftbox-capture"]),
    );
    // Both ends of what it has to do with the camera are told, and neither
    // tells what the page is made of.
    for (const scope of ["undici", "http"]) {
      expect(spans.map((span) => span.scope)).toContain(
        `@opentelemetry/instrumentation-${scope}`,
      );
    }
    expect(receiver.text()).not.toContain("private-folder");
  });

  test("tells which version gave no picture and why, and nothing of what it is made of, and ends well all the same", async () => {
    const env = await published();
    const { origin } = await camera(503);

    const ended = await run({ ...env, DRAFTBOX_CAMERA: origin });

    expect(ended).toMatchObject({ code: 0, signal: null, error: "" });
    expect(ended.records).toEqual([
      {
        level: "warn",
        time: expect.any(String),
        pid: expect.any(Number),
        hostname: expect.any(String),
        msg: "draftbox could not picture a version",
        prototypeId: ID,
        number: 1,
        reason: "503",
      },
      expect.objectContaining({
        level: "info",
        msg: "draftbox took pictures",
        taken: 0,
        failed: 1,
        left: 1,
      }),
    ]);
    expect(await previews()).toMatchObject([{ picture: null, failures: 1 }]);
  });

  test("ends with a status that tells of a camera that pictures nothing, not even a page that is known to be good, and stores nothing", async () => {
    const env = await published();
    const { origin } = await camera(403, { known: 403 });

    const ended = await run({ ...env, DRAFTBOX_CAMERA: origin });

    expect(ended).toMatchObject({ code: 1, signal: null, error: "" });
    expect(ended.records).toMatchObject([
      { level: "info", taken: 0, failed: 0, left: 1 },
      {
        level: "error",
        msg: "draftbox was kept from taking pictures",
        err: {
          message:
            "the camera cannot picture a page that is known to be good: 403",
        },
      },
    ]);
    expect(await previews()).toEqual([]);
  });

  test("ends with a status that tells of a camera that is not there, and stores nothing", async () => {
    const env = await published();
    const nowhere = `http://127.0.0.1:${await freePort()}`;

    const ended = await run({ ...env, DRAFTBOX_CAMERA: nowhere });

    expect(ended).toMatchObject({ code: 1, signal: null, error: "" });
    expect(ended.records).toMatchObject([
      { level: "info", msg: "draftbox took pictures", taken: 0, left: 1 },
      {
        level: "error",
        msg: "draftbox was kept from taking pictures",
        err: { code: "ECONNREFUSED" },
      },
    ]);
    expect(await previews()).toEqual([]);
  });

  test.each([
    [{ DRAFTBOX_CAMERA: undefined }, "missing-camera"],
    [{ DRAFTBOX_LOG_LEVEL: "loud" }, "invalid-log-level"],
    [{ OTEL_CONFIG_FILE: "/etc/otel.yaml" }, "unsupported-otel-config-file"],
  ])("fails with %o, and tells why", async (different, error) => {
    const env = await published();

    const ended = await run({
      ...env,
      DRAFTBOX_CAMERA: "http://camera:3000",
      ...different,
    });

    expect(ended).toMatchObject({ code: 1, signal: null, error: "" });
    expect(ended.records).toMatchObject([
      { level: "fatal", msg: "draftbox cannot take pictures", err: error },
    ]);
  });
});
