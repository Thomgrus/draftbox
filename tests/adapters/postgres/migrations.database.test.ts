import { once } from "node:events";
import { createServer } from "node:net";
import { inspect } from "node:util";
import { describe, expect, inject, onTestFinished, test } from "vitest";
import {
  ConnectionFailure,
  QueryFailure,
} from "../../../src/adapters/postgres/failure.ts";
import { migrate } from "../../../src/adapters/postgres/migrations.ts";
import { parseDatabaseUrl } from "../../../src/adapters/postgres/settings.ts";
import { freePort } from "../../run-resources.ts";
import { unwrap } from "../../unwrap.ts";
import { freshDatabase, schemaTables, writtenMigrations } from "./fresh.ts";

const PATIENCE = 300;
const PASSWORD = "secret-of-the-test";

async function fresh() {
  const database = await freshDatabase(inject("databaseUrl"));
  onTestFinished(() => database.close());
  return { ...database, url: unwrap(parseDatabaseUrl(database.url)) };
}

describe("migrate", () => {
  test("brings a database that has seen none up to the schema, and lets go of it", async () => {
    const database = await fresh();

    await migrate(database.url, PATIENCE);

    expect(await database.tables()).toEqual(schemaTables());
    expect(await database.migrations()).toBe(await writtenMigrations());
    expect(await database.connections()).toBe(0);
  });

  test("leaves a database that is up to date as it is", async () => {
    const database = await fresh();
    await migrate(database.url, PATIENCE);

    await migrate(database.url, PATIENCE);

    expect(await database.migrations()).toBe(await writtenMigrations());
    expect(await database.connections()).toBe(0);
  });

  test("fails when the database does not answer, without its password", async () => {
    const port = await freePort();
    const nowhere = `postgres://postgres:${PASSWORD}@127.0.0.1:${port}/postgres`;

    const error = await migrate(
      unwrap(parseDatabaseUrl(nowhere)),
      PATIENCE,
    ).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(QueryFailure);
    expect(error).toMatchObject({
      cause: expect.objectContaining({ code: "ECONNREFUSED", port }),
    });
    expect(error).toMatchObject({ cause: expect.any(ConnectionFailure) });
    expect(inspect(error, { depth: Infinity, showHidden: true })).not.toContain(
      PASSWORD,
    );
  });

  test("gives up on a database that takes too long to answer", async () => {
    const silent = createServer(() => {});
    silent.listen(0, "127.0.0.1");
    await once(silent, "listening");
    onTestFinished(() => void silent.close());
    const address = silent.address();
    if (address === null || typeof address === "string") throw new Error();
    const there = `postgres://postgres:postgres@127.0.0.1:${address.port}/postgres`;
    const before = performance.now();

    const error = await migrate(
      unwrap(parseDatabaseUrl(there)),
      PATIENCE,
    ).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(QueryFailure);
    expect(error).toMatchObject({
      cause: expect.objectContaining({
        message: expect.stringContaining("timeout"),
      }),
    });
    expect(performance.now() - before).toBeLessThan(PATIENCE + 2_000);
  });
});
