import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { AwsClient } from "aws4fetch";
import { Pool } from "pg";
import { afterAll, describe, expect, inject, test } from "vitest";
import { sweepOnce } from "../../src/composition/assembly.ts";
import { parseSweepConfig } from "../../src/composition/config.ts";
import { freePort } from "../run-resources.ts";
import { unwrap } from "../unwrap.ts";
import { environment, recordsOf, UNHANDLED } from "./installation.ts";

const pool = new Pool({ connectionString: inject("databaseUrl") });
const root = new AwsClient({ ...inject("storage"), service: "s3" });
const ID = "sweptaaaaaaa";

afterAll(() => pool.end());

// What an installation sets for the sweep: where things are kept, and
// nothing of where the application answers or who signs people in.
async function kept() {
  const { DATABASE_URL, ...all } = await environment("https://unused.example");
  const storage = Object.fromEntries(
    Object.entries(all).filter(([name]) => name.includes("_STORAGE_")),
  );
  return { DATABASE_URL, ...storage };
}

// A prototype deleted long ago, with a file left in the storage. Resolves
// to the address of the file.
async function leftover(env: Record<string, string>) {
  await pool.query("TRUNCATE deleted_prototypes");
  await pool.query(
    "INSERT INTO deleted_prototypes VALUES ($1, now() - interval '1 day')",
    [ID],
  );
  const { DRAFTBOX_STORAGE_ENDPOINT, DRAFTBOX_STORAGE_BUCKET } = env;
  const file = `${DRAFTBOX_STORAGE_ENDPOINT}/${DRAFTBOX_STORAGE_BUCKET}/${ID}/file`;
  const put = await root.fetch(file, { method: "PUT", body: "left" });
  if (!put.ok) throw new Error(`file not put: ${put.status}`);
  return file;
}

async function deletions() {
  const { rows } = await pool.query("SELECT id FROM deleted_prototypes");
  return rows;
}

// Runs the sweep as an installation does, with nothing in its environment
// but what is given, to its end.
async function run(env: Record<string, string | undefined>) {
  const child = spawn(process.execPath, ["dist/composition/sweep.js"], {
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const said = { out: "", error: "" };
  child.stdout.on("data", (chunk) => {
    said.out += chunk;
  });
  child.stderr.on("data", (chunk) => {
    said.error += chunk;
  });
  const [code, signal] = await once(child, "close");
  return { code, signal, said };
}

// One sweep in this process, on connections that go by a name of their
// own, and how many of them are left.
async function sweeping(different: Record<string, string> = {}) {
  const env = await kept();
  await leftover(env);
  const name = `draftbox-${randomUUID()}`;
  const url = new URL(env.DATABASE_URL);
  url.searchParams.set("application_name", name);
  const config = parseSweepConfig({
    ...env,
    ...different,
    DATABASE_URL: url.href,
  });
  const reported: unknown[] = [];
  const swept = sweepOnce(unwrap(config), (error) => reported.push(error));
  const connections = async () =>
    (
      await pool.query(
        "SELECT pid FROM pg_stat_activity WHERE application_name = $1",
        [name],
      )
    ).rows.length;
  return { swept, connections, reported };
}

describe("sweepOnce", () => {
  test("tells how many deleted prototypes lost their files, and lets go of the database", async () => {
    const { swept, connections, reported } = await sweeping();

    expect(await swept).toEqual({ prototypes: 1, contents: 0 });
    expect(await connections()).toBe(0);
    expect(await deletions()).toEqual([]);
    expect(reported).toEqual([]);
  });

  test("fails when the storage does not answer, and lets go of the database", async () => {
    const nowhere = `http://127.0.0.1:${await freePort()}`;
    const { swept, connections } = await sweeping({
      DRAFTBOX_STORAGE_ENDPOINT: nowhere,
    });

    await expect(swept).rejects.toThrow();
    expect(await connections()).toBe(0);
    expect(await deletions()).toEqual([{ id: ID }]);
  });
});

describe("sweep", () => {
  test("removes the files of a prototype deleted long ago, says so and ends", async () => {
    const env = await kept();
    const file = await leftover(env);

    const ended = await run(env);

    expect(ended).toMatchObject({ code: 0, signal: null, said: { error: "" } });
    expect(recordsOf(ended.said.out)).toMatchObject([
      { level: "info", msg: "draftbox swept", prototypes: 1, contents: 0 },
    ]);
    expect((await root.fetch(file, { method: "HEAD" })).status).toBe(404);
    expect(await deletions()).toEqual([]);
  });

  test.each([
    [{ DATABASE_URL: undefined }, "missing-database-url"],
    [{ DRAFTBOX_LOG_LEVEL: "loud" }, "invalid-log-level"],
  ])("fails with %o, and tells why", async (different, error) => {
    const ended = await run({ ...(await kept()), ...different });

    expect(ended).toMatchObject({ code: 1, signal: null, said: { error: "" } });
    expect(recordsOf(ended.said.out)).toMatchObject([
      { level: "fatal", msg: "draftbox cannot sweep", err: error },
    ]);
  });

  test("ends with what is thrown and caught nowhere, written as a record", async () => {
    const env = await kept();
    await leftover(env);

    const ended = await run({ ...env, NODE_OPTIONS: `--import=${UNHANDLED}` });

    expect(ended).toMatchObject({ code: 1, signal: null, said: { error: "" } });
    expect(recordsOf(ended.said.out)).toMatchObject([
      { msg: "draftbox swept" },
      {
        level: "fatal",
        msg: "draftbox fails",
        err: { type: "Error", message: "nothing awaits this" },
      },
    ]);
  });

  test("fails when the storage does not answer, keeps the deletion and ends", async () => {
    const env = await kept();
    await leftover(env);
    const nowhere = `http://127.0.0.1:${await freePort()}`;

    const ended = await run({ ...env, DRAFTBOX_STORAGE_ENDPOINT: nowhere });

    expect(ended).toMatchObject({ code: 1, signal: null, said: { error: "" } });
    expect(recordsOf(ended.said.out)).toMatchObject([
      {
        level: "fatal",
        msg: "draftbox cannot sweep",
        err: { type: "StorageUnreachableError" },
      },
    ]);
    expect(await deletions()).toEqual([{ id: ID }]);
  });
});
