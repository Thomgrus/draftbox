import { spawn } from "node:child_process";
import { once } from "node:events";
import { rm } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, inject, onTestFinished, test } from "vitest";
import {
  freshDatabase,
  LET_GO,
  schemaTables,
  writtenMigrations,
} from "../adapters/postgres/fresh.ts";
import { freePort, temporaryDirectory } from "../run-resources.ts";
import { recordsOf, UNHANDLED } from "./installation.ts";
import { otlpReceiver, sendingTo } from "./otlp-receiver.ts";

const ENTRY = resolve("dist/composition/migrate.js");
// Found from anywhere, as the entry is.
const PRELOAD = resolve("dist/composition/telemetry.js");
const PASSWORD = "secret-of-the-test";

async function fresh() {
  const database = await freshDatabase(inject("databaseUrl"));
  onTestFinished(() => database.close());
  return database;
}

// Runs the command as an installation does, with nothing in its
// environment but what is given, to its end, from a directory of its own:
// it finds the migrations wherever it is run from.
async function run(
  env: Record<string, string | undefined>,
  preload: readonly string[] = [],
) {
  const elsewhere = await temporaryDirectory("draftbox-migrate-");
  onTestFinished(() => rm(elsewhere, { recursive: true, force: true }));
  const child = spawn(process.execPath, [...preload, ENTRY], {
    cwd: elsewhere,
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

describe("migrate", () => {
  test("brings the database up to the schema, says so and ends", async () => {
    const database = await fresh();

    const ended = await run({ DATABASE_URL: database.url });

    expect(ended).toMatchObject({ code: 0, signal: null, said: { error: "" } });
    expect(recordsOf(ended.said.out)).toMatchObject([
      { level: "info", msg: "draftbox migrated" },
    ]);
    expect(await database.tables()).toEqual(schemaTables());
    expect(await database.migrations()).toBe(await writtenMigrations());
    await expect.poll(database.connections, LET_GO).toBe(0);
  });

  test("leaves a database that is up to date as it is, and ends", async () => {
    const database = await fresh();
    await run({ DATABASE_URL: database.url });

    const ended = await run({ DATABASE_URL: database.url });

    expect(ended).toMatchObject({ code: 0, signal: null, said: { error: "" } });
    expect(recordsOf(ended.said.out)).toMatchObject([
      { level: "info", msg: "draftbox migrated" },
    ]);
    expect(await database.migrations()).toBe(await writtenMigrations());
  });

  test.each([
    [{ DATABASE_URL: undefined }, "missing-database-url"],
    [{ DATABASE_URL: "mysql://db.example/draftbox" }, "invalid-database-url"],
    [{ DRAFTBOX_LOG_LEVEL: "loud" }, "invalid-log-level"],
  ])("fails with %o, and tells why", async (env, error) => {
    const database = await fresh();

    const ended = await run({ DATABASE_URL: database.url, ...env });

    expect(ended).toMatchObject({ code: 1, signal: null, said: { error: "" } });
    expect(recordsOf(ended.said.out)).toMatchObject([
      { level: "fatal", msg: "draftbox cannot migrate", err: error },
    ]);
    expect(await database.migrations()).toBe(0);
  });

  test("fails when the database does not answer, without its password, and ends", async () => {
    const port = await freePort();
    const nowhere = `postgres://postgres:${PASSWORD}@127.0.0.1:${port}/postgres`;

    const ended = await run({ DATABASE_URL: nowhere });

    expect(ended).toMatchObject({ code: 1, signal: null, said: { error: "" } });
    expect(recordsOf(ended.said.out)).toMatchObject([
      {
        level: "fatal",
        msg: "draftbox cannot migrate",
        err: { type: "ConnectionFailure" },
      },
    ]);
    expect(ended.said.out).not.toContain(PASSWORD);
  });

  test("ends with what is thrown and caught nowhere, written as a record", async () => {
    const database = await fresh();

    const ended = await run({
      DATABASE_URL: database.url,
      NODE_OPTIONS: `--import=${UNHANDLED}`,
    });

    expect(ended).toMatchObject({ code: 1, signal: null, said: { error: "" } });
    expect(recordsOf(ended.said.out)).toMatchObject([
      { msg: "draftbox migrated" },
      {
        level: "fatal",
        msg: "draftbox fails",
        err: { type: "Error", message: "nothing awaits this" },
      },
    ]);
  });
});

describe("migrate, with telemetry", () => {
  test("sends its records as a service of its own before it ends", async () => {
    const database = await fresh();
    const receiver = await otlpReceiver();

    const ended = await run(
      { DATABASE_URL: database.url, ...sendingTo(receiver) },
      ["--import", PRELOAD],
    );

    expect(ended).toMatchObject({ code: 0, signal: null, said: { error: "" } });
    expect(receiver.logs()).toEqual([
      expect.objectContaining({
        service: "draftbox-migrate",
        body: "draftbox migrated",
      }),
    ]);
  });
});
