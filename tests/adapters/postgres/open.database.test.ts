import { once } from "node:events";
import { createServer } from "node:net";
import { Client } from "pg";
import { describe, expect, inject, onTestFinished, test, vi } from "vitest";
import { parseDatabaseUrl } from "../../../src/adapters/postgres/settings.ts";
import { openPostgres } from "../../../src/adapters/postgres/store.ts";
import { landing } from "../../contracts/store.ts";
import { freePort } from "../../run-resources.ts";
import { unwrap } from "../../unwrap.ts";

const PATIENCE = 300;
const url = unwrap(parseDatabaseUrl(inject("databaseUrl")));

function open(at = url) {
  const reported: unknown[] = [];
  const postgres = openPostgres(at, PATIENCE, (error) => reported.push(error));
  onTestFinished(() => postgres.close().catch(() => {}));
  return { postgres, reported };
}

describe("openPostgres", () => {
  test("gives the repositories of the database at the address", async () => {
    const { postgres, reported } = open();

    await postgres.ask();

    expect(await postgres.store.spaces.findBySlugs([landing.slug])).toEqual(
      expect.any(Array),
    );
    expect(reported).toEqual([]);
  });

  test("fails to ask a database that does not answer", async () => {
    const nowhere = `postgres://postgres:postgres@127.0.0.1:${await freePort()}/postgres`;
    const { postgres } = open(unwrap(parseDatabaseUrl(nowhere)));

    await expect(postgres.ask()).rejects.toMatchObject({
      code: "ECONNREFUSED",
    });
  });

  test("gives up on a database that takes too long to answer", async () => {
    const silent = createServer(() => {});
    silent.listen(0, "127.0.0.1");
    await once(silent, "listening");
    onTestFinished(() => void silent.close());
    const address = silent.address();
    if (address === null || typeof address === "string") throw new Error();
    const there = `postgres://postgres:postgres@127.0.0.1:${address.port}/postgres`;
    const { postgres } = open(unwrap(parseDatabaseUrl(there)));
    const before = performance.now();

    await expect(postgres.ask()).rejects.toThrow("timeout");

    expect(performance.now() - before).toBeGreaterThanOrEqual(PATIENCE - 5);
    expect(performance.now() - before).toBeLessThan(PATIENCE + 2_000);
  });

  test("tells of a connection that breaks while it waits to be used", async () => {
    const { postgres, reported } = open();
    await postgres.ask();
    const other = new Client({ connectionString: url });
    await other.connect();
    onTestFinished(() => other.end());

    await other.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
         WHERE datname = current_database() AND pid <> pg_backend_pid()`,
    );

    await vi.waitFor(() => expect(reported).toHaveLength(1));
    expect(reported).toEqual([expect.any(Error)]);
    await expect(postgres.ask()).resolves.toBeUndefined();
  });

  test("asks nothing more once it is closed", async () => {
    const { postgres } = open();
    await postgres.ask();

    await postgres.close();

    await expect(postgres.ask()).rejects.toThrow();
  });
});
