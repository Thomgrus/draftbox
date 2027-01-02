import { once } from "node:events";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { inspect } from "node:util";
import { Client, Pool } from "pg";
import { describe, expect, inject, onTestFinished, test } from "vitest";
import { postgresDatabase } from "../../../src/adapters/postgres/database.ts";
import {
  ConnectionFailure,
  PostgresRefusal,
} from "../../../src/adapters/postgres/failure.ts";
import {
  MIGRATION_LOCK,
  type MigrationTimes,
  migrate,
} from "../../../src/adapters/postgres/migrations.ts";
import { parseDatabaseUrl } from "../../../src/adapters/postgres/settings.ts";
import { postgresStore } from "../../../src/adapters/postgres/store.ts";
import { parseProposalId } from "../../../src/domain/access-proposal.ts";
import { parseGrantId } from "../../../src/domain/agent.ts";
import { parseProposedEmail } from "../../../src/domain/email.ts";
import { relay } from "../../composition/installation.ts";
import { hero, landing, pricing } from "../../contracts/store.ts";
import { pictureOf } from "../../picture.ts";
import { freePort } from "../../run-resources.ts";
import { unwrap } from "../../unwrap.ts";
import {
  freshDatabase,
  LET_GO,
  schemaTables,
  writtenMigrations,
} from "./fresh.ts";

// Long enough for a busy machine: a test of what comes too late gives less.
const TIMES: MigrationTimes = {
  patience: 10_000,
  wait: 10_000,
  lock: 10_000,
};
const PASSWORD = "secret-of-the-test";
// What a test allows on top of a wait, for a busy machine.
const MARGIN = 2_000;

async function fresh() {
  const database = await freshDatabase(inject("databaseUrl"));
  onTestFinished(() => database.close());
  return { ...database, url: unwrap(parseDatabaseUrl(database.url)) };
}

// A connection of its own to the database at url, which Postgres lets go
// of with whatever locks it holds when the test ends.
async function holder(url: string) {
  const client = new Client({ connectionString: url });
  client.on("error", () => {});
  await client.connect();
  onTestFinished(() => client.end());
  return client;
}

// Runs migrate, and keeps what it reports.
function migrating(url: string, times = TIMES, folder?: string) {
  const reported: unknown[] = [];
  const done = migrate(
    unwrap(parseDatabaseUrl(url)),
    times,
    (error) => void reported.push(error),
    folder,
  );
  return { done, reported };
}

describe("migrate", () => {
  test("brings a database that has seen none up to the schema, and lets go of it", async () => {
    const database = await fresh();

    await migrating(database.url).done;

    expect(await database.tables()).toEqual(schemaTables());
    expect(await database.migrations()).toBe(await writtenMigrations());
    await expect.poll(database.connections, LET_GO).toBe(0);
  });

  test("brings up to date a database that version 0.8.0 filled, whose versions still read and wait for their pictures", async () => {
    const database = await fresh();
    const older = await mkdtemp(join(tmpdir(), "draftbox-migrations-"));
    onTestFinished(() => rm(older, { recursive: true }));
    await cp("db/drizzle", older, { recursive: true });
    const journal = join(older, "meta/_journal.json");
    const { entries, ...rest } = JSON.parse(await readFile(journal, "utf8"));
    await writeFile(
      journal,
      JSON.stringify({ ...rest, entries: entries.slice(0, 12) }),
    );
    await migrating(database.url, TIMES, older).done;
    const filling = await holder(database.url);
    await filling.query(`
      INSERT INTO spaces VALUES ('${landing.slug}', 'Landing', 'o@example.com', now());
      INSERT INTO prototypes VALUES ('${hero.id}', '${landing.slug}', 'Hero', now());
      INSERT INTO prototype_versions (prototype_id, number, created_at)
        VALUES ('${hero.id}', 1, now()), ('${hero.id}', 2, now());
      INSERT INTO version_files
        SELECT '${hero.id}', number, 'index.html', repeat('a', 64), 120
        FROM prototype_versions;
    `);

    await migrating(database.url).done;

    const pool = new Pool({ connectionString: database.url });
    onTestFinished(() => pool.end());
    const store = postgresStore(postgresDatabase(pool));
    expect(await store.previews.missing(1)).toEqual([hero.id]);
    expect(await store.versions.latest(hero.id)).toMatchObject({ number: 2 });
    await store.previews.keep(hero.id, 2, pictureOf(1));
    expect(await store.previews.missing(1)).toEqual([]);
  });

  test("brings up to date a database that version 0.9.0 filled, whose prototypes are private, while that version still adds some", async () => {
    const database = await fresh();
    const older = await mkdtemp(join(tmpdir(), "draftbox-migrations-"));
    onTestFinished(() => rm(older, { recursive: true }));
    await cp("db/drizzle", older, { recursive: true });
    const journal = join(older, "meta/_journal.json");
    const { entries, ...rest } = JSON.parse(await readFile(journal, "utf8"));
    await writeFile(
      journal,
      JSON.stringify({ ...rest, entries: entries.slice(0, 13) }),
    );
    await migrating(database.url, TIMES, older).done;
    // What version 0.9.0 sends when it adds a prototype.
    const adding = (id: string) => `
      INSERT INTO prototypes (id, space_slug, label, created_at, removal)
        VALUES ('${id}', '${landing.slug}', 'Hero', '2026-01-02', default)`;
    const filling = await holder(database.url);
    await filling.query(`
      INSERT INTO spaces VALUES ('${landing.slug}', 'Landing', 'o@example.com', now());
      ${adding(hero.id)};
    `);

    await migrating(database.url).done;
    await filling.query(adding(pricing.id));

    const pool = new Pool({ connectionString: database.url });
    onTestFinished(() => pool.end());
    const store = postgresStore(postgresDatabase(pool));
    const found = await store.prototypes.findBySpace(landing.slug);
    expect(found.map(({ id }) => id).toSorted()).toEqual([hero.id, pricing.id]);
    expect(found.map(({ openTo }) => openTo)).toEqual([
      { kind: "invited" },
      { kind: "invited" },
    ]);
  });

  test("brings up to date a database that version 0.10.0 filled, and what an agent then proposes goes with what that version still deletes", async () => {
    const database = await fresh();
    const older = await mkdtemp(join(tmpdir(), "draftbox-migrations-"));
    onTestFinished(() => rm(older, { recursive: true }));
    await cp("db/drizzle", older, { recursive: true });
    const journal = join(older, "meta/_journal.json");
    const { entries, ...rest } = JSON.parse(await readFile(journal, "utf8"));
    await writeFile(
      journal,
      JSON.stringify({ ...rest, entries: entries.slice(0, 13) }),
    );
    await migrating(database.url, TIMES, older).done;
    const filling = await holder(database.url);
    await filling.query(`
      INSERT INTO spaces VALUES ('${landing.slug}', 'Landing', 'owner@example.com', now());
      INSERT INTO prototypes VALUES
        ('${hero.id}', '${landing.slug}', 'Hero', now()),
        ('${pricing.id}', '${landing.slug}', 'Pricing', now());
      INSERT INTO authorization_grants (id, payload, expires_at)
        SELECT id, '{"accountId": "owner@example.com", "clientId": "https://agent.example/client.json"}',
          now() + interval '1 day'
        FROM unnest(ARRAY['g1', 'g2']) AS id;
    `);

    await migrating(database.url).done;

    const pool = new Pool({ connectionString: database.url });
    onTestFinished(() => pool.end());
    const { accessProposals } = postgresStore(postgresDatabase(pool));
    const email = unwrap(parseProposedEmail("lea@example.org"));
    for (const [digit, grant, { id: prototypeId }] of [
      ["1", "g1", hero],
      ["2", "g1", pricing],
      ["3", "g2", pricing],
    ] as const) {
      const proposed = await accessProposals.insert(
        unwrap(parseProposalId(digit.repeat(64))),
        { grant: unwrap(parseGrantId(grant)), prototypeId, email },
        60_000,
        3,
      );
      expect(proposed.ok).toBe(true);
    }
    const left = async () =>
      (await pool.query("SELECT left(id, 1) AS id FROM access_proposals")).rows;
    await filling.query(`DELETE FROM prototypes WHERE id = '${hero.id}'`);
    expect(await left()).toEqual([{ id: "2" }, { id: "3" }]);
    await filling.query("DELETE FROM authorization_grants WHERE id = 'g1'");
    expect(await left()).toEqual([{ id: "3" }]);
  });

  test("leaves a database that is up to date as it is", async () => {
    const database = await fresh();
    await migrating(database.url).done;

    await migrating(database.url).done;

    expect(await database.migrations()).toBe(await writtenMigrations());
    await expect.poll(database.connections, LET_GO).toBe(0);
  });

  test("applies each migration once when two run at once", async () => {
    const database = await fresh();

    const both = await Promise.allSettled([
      migrating(database.url).done,
      migrating(database.url).done,
    ]);

    expect(both).toEqual([
      { status: "fulfilled", value: undefined },
      { status: "fulfilled", value: undefined },
    ]);
    expect(await database.tables()).toEqual(schemaTables());
    expect(await database.migrations()).toBe(await writtenMigrations());
  });

  test("waits for another migration to end", async () => {
    const database = await fresh();
    const other = await holder(database.unnamed);
    await other.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK]);

    const { done } = migrating(database.url);
    while ((await database.waiting()) === 0) await delay(20);
    await other.query("SELECT pg_advisory_unlock($1)", [MIGRATION_LOCK]);
    await done;

    expect(await database.migrations()).toBe(await writtenMigrations());
  });

  test("gives up on another migration that does not end in time, and applies nothing", async () => {
    const database = await fresh();
    const other = await holder(database.unnamed);
    await other.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK]);
    const before = performance.now();

    const error = await migrating(database.url, {
      ...TIMES,
      wait: 300,
    }).done.catch((e: unknown) => e);

    expect(error).toBeInstanceOf(PostgresRefusal);
    expect(error).toMatchObject({ code: "55P03" });
    expect(performance.now() - before).toBeLessThan(300 + MARGIN);
    expect(await database.migrations()).toBe(0);
    await expect.poll(database.connections, LET_GO).toBe(0);
  });

  test("gives up on a lock that another holds for longer than it waits", async () => {
    const database = await fresh();
    await migrating(database.url).done;
    const application = await holder(database.unnamed);
    await application.query("BEGIN");
    await application.query(
      "LOCK TABLE drizzle.__drizzle_migrations IN ACCESS EXCLUSIVE MODE",
    );
    const before = performance.now();

    const error = await migrating(database.url, {
      ...TIMES,
      lock: 300,
    }).done.catch((e: unknown) => e);

    expect(error).toBeInstanceOf(PostgresRefusal);
    // With the statement that waited, as the repositories tell it.
    expect(error).toMatchObject({
      code: "55P03",
      query: expect.stringContaining("__drizzle_migrations"),
    });
    expect(performance.now() - before).toBeLessThan(300 + MARGIN);
    await expect.poll(database.connections, LET_GO).toBe(0);
  });

  test("fails, and reports as the repositories do, a connection that breaks while it waits", async () => {
    const database = await fresh();
    const other = await holder(database.unnamed);
    await other.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK]);
    const between = await relay(new URL(database.url));
    onTestFinished(() => between.close());

    const { done, reported } = migrating(between.url);
    while ((await database.waiting()) === 0) await delay(20);
    between.silence();
    const error = await done.catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ConnectionFailure);
    expect(reported).toEqual([expect.any(ConnectionFailure)]);
  });

  test("fails when the database does not answer, without its password", async () => {
    const port = await freePort();
    const nowhere = `postgres://postgres:${PASSWORD}@127.0.0.1:${port}/postgres`;

    const error = await migrating(nowhere).done.catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ConnectionFailure);
    expect(error).toMatchObject({ code: "ECONNREFUSED", port });
    expect(inspect(error, { depth: Infinity, showHidden: true })).not.toContain(
      PASSWORD,
    );
  });

  test("fails as Postgres refuses the connection", async () => {
    const database = await fresh();
    const elsewhere = new URL(database.url);
    elsewhere.pathname = "/draftbox_nowhere";

    const error = await migrating(elsewhere.href).done.catch((e: unknown) => e);

    expect(error).toBeInstanceOf(PostgresRefusal);
    expect(error).toMatchObject({ code: "3D000" });
  });

  test("fails before it connects, and names no file, without migrations to read", async () => {
    const folder = await mkdtemp(join(tmpdir(), "draftbox-migrations-"));
    onTestFinished(() => rm(folder, { recursive: true }));
    const port = await freePort();
    const nowhere = `postgres://postgres:${PASSWORD}@127.0.0.1:${port}/postgres`;

    const error = await migrating(nowhere, TIMES, folder).done.catch(
      (e: unknown) => e,
    );

    expect(error).toEqual(new Error("draftbox cannot read its migrations"));
    expect(inspect(error, { depth: Infinity, showHidden: true })).not.toContain(
      folder,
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
    const patience = 300;
    const before = performance.now();

    const error = await migrating(there, { ...TIMES, patience }).done.catch(
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(ConnectionFailure);
    expect(error).toMatchObject({
      message: expect.stringContaining("timeout"),
    });
    expect(performance.now() - before).toBeLessThan(patience + MARGIN);
  });
});
