import { Pool } from "pg";
import { afterAll, describe, expect, inject, test } from "vitest";
import { postgresDatabase } from "../../../src/adapters/postgres/database.ts";
import { postgresPrototypeRepository } from "../../../src/adapters/postgres/prototype-repository.ts";
import { postgresPrototypeVersionRepository } from "../../../src/adapters/postgres/prototype-version-repository.ts";
import { StoredDataError } from "../../../src/adapters/postgres/row.ts";
import { postgresSpaceAccessRepository } from "../../../src/adapters/postgres/space-access-repository.ts";
import { postgresSpaceRepository } from "../../../src/adapters/postgres/space-repository.ts";
import { parseManifest } from "../../../src/domain/version.ts";
import { prototypeRepositoryContract } from "../../contracts/prototype-repository.ts";
import { prototypeVersionRepositoryContract } from "../../contracts/prototype-version-repository.ts";
import { spaceAccessRepositoryContract } from "../../contracts/space-access-repository.ts";
import { spaceRepositoryContract } from "../../contracts/space-repository.ts";
import {
  always,
  guest,
  hero,
  landing,
  owner,
  type Store,
  viewer,
} from "../../contracts/store.ts";
import { unwrap } from "../../unwrap.ts";

function storeOn(pool: Pool): Store {
  const database = postgresDatabase(pool);
  return {
    spaces: postgresSpaceRepository(database),
    access: postgresSpaceAccessRepository(database),
    prototypes: postgresPrototypeRepository(database),
    versions: postgresPrototypeVersionRepository(database),
  };
}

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
       prototype_versions, version_files`,
  );
  // A pool opens its connections as it goes, and a first connection that is
  // already open would be done before the others start. With all of them
  // open, as many of the things a test does at once do start at once.
  await Promise.all(
    Array.from({ length: CONNECTIONS }, () => pool.query("SELECT 1")),
  );
  return storeOn(pool);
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

    expect(await storeOn(elsewhere).access.find(landing.slug)).toEqual(shared);
  });

  test("commits a publication: other connections read it", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);

    await store.versions.publish(hero.id, () => first);

    expect(await storeOn(elsewhere).versions.latest(hero.id)).toEqual(first);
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
