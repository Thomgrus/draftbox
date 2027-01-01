import { once } from "node:events";
import { connect, createServer, type Socket } from "node:net";
import { inspect } from "node:util";
import { Client } from "pg";
import { describe, expect, inject, onTestFinished, test, vi } from "vitest";
import {
  ConnectionFailure,
  PostgresRefusal,
  QueryFailure,
} from "../../../src/adapters/postgres/failure.ts";
import { parseDatabaseUrl } from "../../../src/adapters/postgres/settings.ts";
import { openPostgres } from "../../../src/adapters/postgres/store.ts";
import { parsePassId } from "../../../src/domain/pass.ts";
import { atHero, hero, landing, visit } from "../../contracts/store.ts";
import { freePort } from "../../run-resources.ts";
import { unwrap } from "../../unwrap.ts";
import { LET_GO } from "./fresh.ts";

const PATIENCE = 300;
const url = unwrap(parseDatabaseUrl(inject("databaseUrl")));

// What was thrown, and everything it holds, as a person could read it.
const whole = (thrown: unknown) =>
  inspect(thrown, { depth: Infinity, showHidden: true });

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

  test("does the work of one alone under a lock, and nothing of another who comes meanwhile, whatever became of the one before", async () => {
    const { postgres, reported } = open();
    const other = open().postgres;
    const lock = 7_001;
    const doing = Promise.withResolvers<string>();
    const begun = Promise.withResolvers<void>();
    const second = vi.fn(async () => "second");

    const first = postgres.alone(lock, () => {
      begun.resolve();
      return doing.promise;
    });
    await begun.promise;
    expect(await other.alone(lock, second)).toBeUndefined();
    expect(second).not.toHaveBeenCalled();
    expect(await other.alone(lock + 1, second)).toBe("second");
    const failure = new Error("failed");
    doing.reject(failure);

    await expect(first).rejects.toBe(failure);
    // Postgres lets go of the lock a moment after the connection is closed.
    await expect.poll(() => other.alone(lock, second), LET_GO).toBe("second");
    expect(reported).toEqual([]);
  });

  test("tells of the connection of a lock that breaks, and goes on with the work", async () => {
    const named = new URL(url);
    named.searchParams.set("application_name", "draftbox_alone");
    const { postgres, reported } = open(unwrap(parseDatabaseUrl(named.href)));
    const other = new Client({ connectionString: url });
    await other.connect();
    onTestFinished(() => other.end());

    const done = await postgres.alone(7_003, async () => {
      await other.query(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = 'draftbox_alone'",
      );
      await expect.poll(() => reported.length).toBeGreaterThan(0);
      return "done";
    });

    expect(done).toBe("done");
    expect(reported[0]).toBeInstanceOf(PostgresRefusal);
  });

  test("fails to work under a lock that Postgres refuses, as it tells", async () => {
    const { postgres } = open();
    const work = vi.fn(async () => "done");

    const error = await postgres.alone(0.5, work).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(PostgresRefusal);
    expect(work).not.toHaveBeenCalled();
  });

  test("fails to ask a database that does not answer", async () => {
    const nowhere = `postgres://postgres:postgres@127.0.0.1:${await freePort()}/postgres`;
    const { postgres } = open(unwrap(parseDatabaseUrl(nowhere)));

    const error = await postgres.ask().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ConnectionFailure);
    expect(error).toMatchObject({
      message: expect.stringMatching(/^connect ECONNREFUSED /),
      code: "ECONNREFUSED",
      syscall: "connect",
      address: "127.0.0.1",
      port: Number(new URL(nowhere).port),
    });
  });

  test("fails to ask a database that is not there with what names the refusal, and not the name", async () => {
    const there = new URL(url);
    there.pathname = "/nowhere_to_be_found";
    const { postgres } = open(unwrap(parseDatabaseUrl(there.href)));

    const error = await postgres.ask().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(PostgresRefusal);
    expect(error).toMatchObject({ code: "3D000" });
    expect(whole(error)).not.toContain("nowhere_to_be_found");
  });

  test("fails each repository, when the database does not answer, with the query and none of its values", async () => {
    const nowhere = `postgres://postgres:postgres@127.0.0.1:${await freePort()}/postgres`;
    const { store } = open(unwrap(parseDatabaseUrl(nowhere))).postgres;
    const pass = unwrap(parsePassId("d".repeat(64)));

    const failures = await Promise.all(
      [
        store.spaces.findBySlugs([landing.slug]),
        store.access.find(landing.slug),
        store.prototypes.findById(hero.id),
        store.versions.latest(hero.id),
        store.sessions.find(visit),
        store.prototypeSessions.find(atHero),
        store.passes.take(pass),
      ].map((asked) => asked.catch((e: unknown) => e)),
    );

    expect(failures).toEqual(failures.map(() => expect.any(QueryFailure)));
    for (const value of [landing.slug, hero.id, visit, atHero, pass]) {
      expect(whole(failures)).not.toContain(value);
    }
  });

  test("fails a repository that asks for a transaction, when the database does not answer, as a failure of the connection", async () => {
    const port = await freePort();
    const nowhere = `postgres://postgres:postgres@127.0.0.1:${port}/postgres`;
    const { store } = open(unwrap(parseDatabaseUrl(nowhere))).postgres;

    const error = await store.prototypes
      .delete(hero.id, () => new Date())
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ConnectionFailure);
    expect(error).toMatchObject({
      message: `connect ECONNREFUSED 127.0.0.1:${port}`,
      code: "ECONNREFUSED",
      syscall: "connect",
      address: "127.0.0.1",
      port,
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

    const error = await postgres.ask().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ConnectionFailure);
    expect(error).toMatchObject({
      message: expect.stringContaining("timeout"),
      code: undefined,
      syscall: undefined,
      address: undefined,
      port: undefined,
    });

    expect(performance.now() - before).toBeGreaterThanOrEqual(PATIENCE - 5);
    expect(performance.now() - before).toBeLessThan(PATIENCE + 2_000);
  });

  test("fails a repository, when the database takes too long to answer, with what the pool tells", async () => {
    const silent = createServer(() => {});
    silent.listen(0, "127.0.0.1");
    await once(silent, "listening");
    onTestFinished(() => void silent.close());
    const address = silent.address();
    if (address === null || typeof address === "string") throw new Error();
    const there = `postgres://postgres:postgres@127.0.0.1:${address.port}/postgres`;
    const { store } = open(unwrap(parseDatabaseUrl(there))).postgres;

    const error = await store.spaces
      .findBySlugs([landing.slug])
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(QueryFailure);
    expect(error).toMatchObject({
      cause: { message: "Connection terminated due to connection timeout" },
    });
    expect(whole(error)).not.toContain(landing.slug);
  });

  test("fails a repository whose connection is cut during the query with what pg tells", async () => {
    // Stands between the pool and the database, and ends the connection
    // that sends a query once told to.
    const database = new URL(url);
    let cutting = false;
    const proxy = createServer((socket) => {
      const upstream = connect(Number(database.port), database.hostname);
      socket.on("error", () => {});
      upstream.on("error", () => {});
      socket.on("close", () => upstream.destroy());
      socket.on("data", (data) => {
        if (cutting) socket.destroy();
        else upstream.write(data);
      });
      upstream.pipe(socket);
    });
    proxy.listen(0, "127.0.0.1");
    await once(proxy, "listening");
    onTestFinished(() => void proxy.close());
    const address = proxy.address();
    if (address === null || typeof address === "string") throw new Error();
    const there = new URL(url);
    there.hostname = "127.0.0.1";
    there.port = String(address.port);
    const { postgres } = open(unwrap(parseDatabaseUrl(there.href)));
    await postgres.ask();
    cutting = true;

    const error = await postgres.store.spaces
      .findBySlugs([landing.slug])
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(QueryFailure);
    expect(error).toMatchObject({
      cause: { message: "Connection terminated unexpectedly" },
    });
    expect(whole(error)).not.toContain(landing.slug);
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
    expect(reported).toEqual([expect.any(PostgresRefusal)]);
    expect(reported).toMatchObject([{ code: "57P01" }]);
    await expect(postgres.ask()).resolves.toBeUndefined();
  });

  test("tells of a connection whose socket breaks while it waits to be used, and of nothing pg keeps of it", async () => {
    // Stands between the pool and the database, to cut the connections.
    const database = new URL(url);
    const between = new Set<Socket>();
    const proxy = createServer((socket) => {
      const upstream = connect(Number(database.port), database.hostname);
      between.add(socket);
      socket.on("error", () => {});
      upstream.on("error", () => {});
      socket.on("close", () => upstream.destroy());
      socket.pipe(upstream).pipe(socket);
    });
    proxy.listen(0, "127.0.0.1");
    await once(proxy, "listening");
    onTestFinished(() => void proxy.close());
    const address = proxy.address();
    if (address === null || typeof address === "string") throw new Error();
    const there = new URL(url);
    there.hostname = "127.0.0.1";
    there.port = String(address.port);
    const { postgres, reported } = open(unwrap(parseDatabaseUrl(there.href)));
    await postgres.ask();

    for (const socket of between) socket.resetAndDestroy();

    await vi.waitFor(() => expect(reported).toHaveLength(1));
    expect(reported).toEqual([expect.any(ConnectionFailure)]);
    expect(reported).toMatchObject([
      { message: "read ECONNRESET", code: "ECONNRESET", syscall: "read" },
    ]);
    for (const kept of [
      String(address.port),
      "secretKey",
      "processID",
      "connectionParameters",
      "password",
    ]) {
      expect(whole(reported)).not.toContain(kept);
    }
  });

  test("asks nothing more once it is closed", async () => {
    const { postgres } = open();
    await postgres.ask();

    await postgres.close();

    await expect(postgres.ask()).rejects.toThrow();
  });
});
