import { Pool } from "pg";
import { afterAll, describe, expect, inject, test, vi } from "vitest";
import { postgresDatabase } from "../../../src/adapters/postgres/database.ts";
import { StoredDataError } from "../../../src/adapters/postgres/row.ts";
import { postgresStore } from "../../../src/adapters/postgres/store.ts";
import { parseManifest } from "../../../src/domain/version.ts";
import { passRepositoryContract } from "../../contracts/pass-repository.ts";
import { prototypeRepositoryContract } from "../../contracts/prototype-repository.ts";
import { prototypeSessionRepositoryContract } from "../../contracts/prototype-session-repository.ts";
import { prototypeVersionRepositoryContract } from "../../contracts/prototype-version-repository.ts";
import { sessionRepositoryContract } from "../../contracts/session-repository.ts";
import { spaceAccessRepositoryContract } from "../../contracts/space-access-repository.ts";
import { spaceRepositoryContract } from "../../contracts/space-repository.ts";
import {
  always,
  clients,
  guest,
  hero,
  landing,
  owner,
  pricing,
  type Store,
  viewer,
} from "../../contracts/store.ts";
import { unwrap } from "../../unwrap.ts";

const CONNECTIONS = 10;
const pool = new Pool({
  connectionString: inject("databaseUrl"),
  max: CONNECTIONS,
});
// Reads through connections of its own, so it sees only what was committed.
const elsewhere = new Pool({ connectionString: inject("databaseUrl") });

afterAll(async () => {
  await pool.end();
  await elsewhere.end();
});

async function open(): Promise<Store> {
  await pool.query(
    `TRUNCATE spaces, space_viewers, prototypes, prototype_viewers,
       prototype_versions, version_files, sessions, prototype_sessions, passes,
       deleted_prototypes`,
  );
  // A pool opens its connections as it goes, and a first connection that is
  // already open would be done before the others start. With all of them
  // open, as many of the things a test does at once do start at once.
  await Promise.all(
    Array.from({ length: CONNECTIONS }, () => pool.query("SELECT 1")),
  );
  return postgresStore(postgresDatabase(pool));
}

// Makes writes cross: each of them is in its transaction before any of them
// inserts. A lock on the table lets them read it and holds their inserts,
// until every one of them waits for a lock, whichever lock that is.
async function crossing<Written>(
  table: "spaces" | "prototypes" | "prototype_viewers" | "version_files",
  writes: readonly (() => Promise<Written>)[],
): Promise<Written[]> {
  const holder = await elsewhere.connect();
  await holder.query("BEGIN");
  await holder.query(`LOCK TABLE ${table} IN SHARE MODE`);
  const written = Promise.all(writes.map((write) => write()));
  try {
    await vi.waitFor(
      async () => {
        const { rows } = await holder.query(
          `SELECT count(*)::int AS waiting FROM pg_stat_activity
             WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        expect(rows).toEqual([{ waiting: writes.length }]);
      },
      { timeout: 10_000 },
    );
  } finally {
    await holder.query("ROLLBACK");
    holder.release();
  }
  return written;
}

const site = unwrap(
  parseManifest([{ path: "index.html", hash: "a".repeat(64), size: 120 }]),
);
const first = {
  prototypeId: hero.id,
  number: 1,
  files: site,
  createdAt: new Date("2026-03-01T08:30:00Z"),
};

describe("Postgres store", () => {
  spaceRepositoryContract(open);
  spaceAccessRepositoryContract(open);
  prototypeRepositoryContract(open);
  prototypeVersionRepositoryContract(open);
  sessionRepositoryContract(open);
  prototypeSessionRepositoryContract(open);
  passRepositoryContract(open);

  test("stores one of two spaces whose foundings cross, for an owner who may own one", async () => {
    const store = await open();

    const inserted = await crossing(
      "spaces",
      [landing, clients].map(
        (each) => () => store.spaces.insert(each, owner, (owned) => owned < 1),
      ),
    );

    expect(inserted.filter((result) => result.ok)).toHaveLength(1);
    expect(inserted).toContainEqual({ ok: false, error: "too-many-spaces" });
  });

  test("stores one of two prototypes whose additions cross, in a space that may hold one", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);

    const inserted = await crossing(
      "prototypes",
      [hero, pricing].map(
        (each) => () => store.prototypes.insert(each, (held) => held < 1),
      ),
    );

    expect(inserted.filter((result) => result.ok)).toHaveLength(1);
    expect(inserted).toContainEqual({
      ok: false,
      error: "too-many-prototypes",
    });
  });

  test("ends a deletion and a change of access that cross, with no share of the prototype left", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    await store.access.update(landing.slug, () => ({
      ok: true,
      value: {
        owner,
        viewers: new Set(),
        prototypeViewers: new Map([[hero.id, new Set([guest])]]),
      },
    }));

    const ended = await crossing<unknown>("prototype_viewers", [
      () => store.prototypes.delete(hero.id, first.createdAt),
      () =>
        store.access.update(landing.slug, (current) => ({
          ok: true,
          value: { ...current, viewers: new Set([viewer]) },
        })),
    ]);

    expect(ended).toEqual([true, { ok: true, value: undefined }]);
    expect(await store.access.find(landing.slug)).toEqual({
      owner,
      viewers: new Set([viewer]),
      prototypeViewers: new Map(),
    });
  });

  test("ends a deletion and a publication that cross, with no version left", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);

    const [deleted, published] = await crossing<unknown>("version_files", [
      () => store.prototypes.delete(hero.id, first.createdAt),
      () => store.versions.publish(hero.id, () => first),
    ]);

    expect(deleted).toBe(true);
    expect([first, undefined]).toContainEqual(published);
    expect(await store.prototypes.findById(hero.id)).toBeUndefined();
    expect(await store.versions.latest(hero.id)).toBeUndefined();
  });

  test("commits an access update: other connections read it", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    const shared = {
      owner,
      viewers: new Set([viewer]),
      prototypeViewers: new Map(),
    };

    await store.access.update(landing.slug, () => ({
      ok: true,
      value: shared,
    }));

    expect(
      await postgresStore(postgresDatabase(elsewhere)).access.find(
        landing.slug,
      ),
    ).toEqual(shared);
  });

  test("commits a publication: other connections read it", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);

    await store.versions.publish(hero.id, () => first);

    expect(
      await postgresStore(postgresDatabase(elsewhere)).versions.latest(hero.id),
    ).toEqual(first);
  });

  test("stores none of an access update that fails halfway", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    const sharingAPrototypeThatIsNotStored = {
      owner,
      viewers: new Set([viewer]),
      prototypeViewers: new Map([[hero.id, new Set([guest])]]),
    };

    const updated = store.access.update(landing.slug, () => ({
      ok: true,
      value: sharingAPrototypeThatIsNotStored,
    }));

    await expect(updated).rejects.toThrow();
    expect(await store.access.find(landing.slug)).toEqual({
      owner,
      viewers: new Set(),
      prototypeViewers: new Map(),
    });
  });

  test("stores none of a publication that fails, and goes on working", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    const failure = new Error("next failed");

    const failed = store.versions.publish(hero.id, () => {
      throw failure;
    });

    await expect(failed).rejects.toBe(failure);
    expect(await store.versions.latest(hero.id)).toBeUndefined();
    expect(await store.versions.publish(hero.id, () => first)).toEqual(first);
  });

  test("refuses to read a stored value that the domain rejects", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await pool.query("UPDATE spaces SET owner_email = 'not an email'");

    await expect(store.access.find(landing.slug)).rejects.toBeInstanceOf(
      StoredDataError,
    );
  });
});
