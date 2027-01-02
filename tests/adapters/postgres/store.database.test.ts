import { sql } from "drizzle-orm";
import * as fc from "fast-check";
import { Pool, type PoolClient } from "pg";
import { afterAll, describe, expect, inject, test, vi } from "vitest";
import { postgresDatabase } from "../../../src/adapters/postgres/database.ts";
import { PostgresRefusal } from "../../../src/adapters/postgres/failure.ts";
import { StoredDataError } from "../../../src/adapters/postgres/row.ts";
import { postgresStore } from "../../../src/adapters/postgres/store.ts";
import { prepareVersion } from "../../../src/application/prepare-version.ts";
import { publishVersion } from "../../../src/application/publish-version.ts";
import { canViewPrototype } from "../../../src/domain/access.ts";
import { LIMITS } from "../../../src/domain/limits.ts";
import { parsePassChallenge, parsePassId } from "../../../src/domain/pass.ts";
import {
  parsePrototypeSessionId,
  parseSessionId,
} from "../../../src/domain/session.ts";
import {
  parseContentHash,
  parseManifest,
} from "../../../src/domain/version.ts";
import { passRepositoryContract } from "../../contracts/pass-repository.ts";
import { previewRepositoryContract } from "../../contracts/preview-repository.ts";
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
  prototypeOf,
  publishIn,
  type Store,
  viewer,
} from "../../contracts/store.ts";
import { pictureOf } from "../../picture.ts";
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
       prototype_versions, version_files, prototype_previews, sessions,
       prototype_sessions, passes, deleted_prototypes, loose_contents,
       publishing_tickets, access_proposals`,
  );
  // A pool opens its connections as it goes, and a first connection that is
  // already open would be done before the others start. With all of them
  // open, as many of the things a test does at once do start at once.
  await Promise.all(
    Array.from({ length: CONNECTIONS }, () => pool.query("SELECT 1")),
  );
  // How far ahead of the clock of the database the store reads it.
  let ahead = 0;
  return {
    ...postgresStore(
      postgresDatabase(pool),
      () => sql`now() + make_interval(secs => ${ahead / 1000})`,
    ),
    age(milliseconds) {
      ahead += milliseconds;
    },
  };
}

// Resolves once as many of the things under way wait for a lock, whichever
// lock that is.
function waiting(asker: PoolClient, count: number): Promise<void> {
  return vi.waitFor(
    async () => {
      const { rows } = await asker.query(
        `SELECT count(*)::int AS waiting FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      expect(rows).toEqual([{ waiting: count }]);
    },
    { timeout: 10_000 },
  );
}

// Makes writes cross. Another connection holds what a statement locks, and
// each write is started once those before it wait for a lock: they are all
// inside their transactions together, in a known order, when the lock goes.
// between is called just before it does.
async function crossing<Written>(
  lock: string,
  writes: readonly (() => Promise<Written>)[],
  between: () => void = () => {},
): Promise<Written[]> {
  const holder = await elsewhere.connect();
  await holder.query("BEGIN");
  await holder.query(lock);
  const written: Promise<Written>[] = [];
  try {
    for (const write of writes) {
      written.push(write());
      await waiting(holder, written.length);
    }
    between();
  } finally {
    await holder.query("ROLLBACK");
    holder.release();
  }
  return Promise.all(written);
}

// A lock that lets a table be read and holds what writes to it.
function writesTo(
  table:
    | "spaces"
    | "prototypes"
    | "prototype_viewers"
    | "version_files"
    | "deleted_prototypes"
    | "loose_contents",
) {
  return `LOCK TABLE ${table} IN SHARE MODE`;
}

const page = { path: "index.html", hash: "a".repeat(64), size: 120 };
const site = unwrap(parseManifest([page]));
const first = {
  prototypeId: hero.id,
  number: 1,
  files: site,
  createdAt: new Date("2026-03-01T08:30:00Z"),
  client: undefined,
};

const notFound = { ok: false, error: "prototype-not-found" };
const A = unwrap(parseContentHash("a".repeat(64)));
const later = new Date(first.createdAt.getTime() + 1);

// What the database has written down for the sweep.
async function loose() {
  const { rows } = await pool.query("SELECT hash, since FROM loose_contents");
  return rows;
}

// A sweep of what was claimed by the instant of first, at later.
const sweepOf = {
  claimedBy: first.createdAt,
  sendTime: LIMITS.removalSendTime,
  removalTime: LIMITS.removalTime,
};

// A store on one connection: what holds it while something else is asked
// stops everything.
async function onOneConnection<Done>(
  use: (store: ReturnType<typeof postgresStore>) => Promise<Done>,
): Promise<Done> {
  const single = new Pool({ connectionString: inject("databaseUrl"), max: 1 });
  try {
    return await use(postgresStore(postgresDatabase(single)));
  } finally {
    await single.end();
  }
}

describe("Postgres store", () => {
  spaceRepositoryContract(open);
  spaceAccessRepositoryContract(open);
  prototypeRepositoryContract(open);
  prototypeVersionRepositoryContract(open);
  previewRepositoryContract(open);
  sessionRepositoryContract(open);
  prototypeSessionRepositoryContract(open);
  passRepositoryContract(open);

  test("names and counts in each space what the rule of the domain lets someone view, and nothing else", async () => {
    const people = [owner, viewer, guest];
    const someone = fc.constantFrom(...people);
    const some = fc.uniqueArray(someone);
    const spaces = fc.tuple(
      ...[landing, clients].map((space) =>
        fc.record({
          space: fc.constant(space),
          owner: someone,
          viewers: some,
          // Those its prototypes are shared with, each pictured or not.
          prototypes: fc.array(
            fc.record({ viewers: some, pictured: fc.boolean() }),
            { maxLength: 3 },
          ),
        }),
      ),
    );
    await fc.assert(
      fc.asyncProperty(spaces, async (drawn) => {
        const store = await open();
        const all = drawn.flatMap(({ space, prototypes }) =>
          prototypes.map((prototype, index) => ({
            ...prototypeOf(`${space.slug.slice(0, 11)}${index}`, space),
            ...prototype,
          })),
        );
        for (const { space, owner: founder } of drawn) {
          await store.spaces.insert(space, founder, always);
        }
        for (const { viewers: _, pictured, ...prototype } of all) {
          await store.prototypes.insert(prototype, always);
          await publishIn(store, prototype.id, () => ({
            ...first,
            prototypeId: prototype.id,
          }));
          if (pictured)
            await store.previews.keep(prototype.id, 1, pictureOf(1));
        }
        for (const { space, owner: founder, viewers } of drawn) {
          const access = {
            owner: founder,
            viewers: new Set(viewers),
            prototypeViewers: new Map(
              all
                .filter(({ spaceId }) => spaceId === space.slug)
                .map((each) => [each.id, new Set(each.viewers)]),
            ),
          };
          await store.access.update(space.slug, () => ({
            ok: true,
            value: access,
          }));
          for (const person of people) {
            const mayView = all.filter(
              ({ id, spaceId }) =>
                spaceId === space.slug && canViewPrototype(access, id, person),
            );
            const held = await store.access.viewableBy(person, all.length);
            const told = held.get(space.slug);
            expect(told?.prototypes ?? 0).toBe(mayView.length);
            expect(new Set(told?.published?.pictured)).toEqual(
              new Set(
                mayView.filter(({ pictured }) => pictured).map(({ id }) => id),
              ),
            );
          }
        }
      }),
      { numRuns: 50 },
    );
  });

  test("stores one of two spaces whose foundings cross, for an owner who may own one", async () => {
    const store = await open();

    const inserted = await crossing(
      writesTo("spaces"),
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
      writesTo("prototypes"),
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

    const ended = await crossing<unknown>(writesTo("prototype_viewers"), [
      () => store.prototypes.delete(hero.id, () => first.createdAt),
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

    const [deleted, published] = await crossing<unknown>(
      writesTo("version_files"),
      [
        () => store.prototypes.delete(hero.id, () => first.createdAt),
        () => publishIn(store, hero.id, () => first),
      ],
    );

    expect(deleted).toBe(true);
    expect([{ ok: true, value: first }, notFound]).toContainEqual(published);
    expect(await store.prototypes.findById(hero.id)).toBeUndefined();
    expect(await store.versions.latest(hero.id)).toBeUndefined();
  });

  // What is known of how prototypes look, which no repository hands over.
  async function previews() {
    const { rows } = await elsewhere.query(
      "SELECT prototype_id, number, picture, failures FROM prototype_previews",
    );
    return rows;
  }

  test("keeps a picture byte for byte, in place of that of an older version, and none of a newer one that failed", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    await publishIn(store, hero.id, () => first);
    await publishIn(store, hero.id, () => ({ ...first, number: 2 }));
    await publishIn(store, hero.id, () => ({ ...first, number: 3 }));
    const row = { prototype_id: hero.id, failures: 0 };

    await store.previews.keep(hero.id, 1, pictureOf(1));
    expect(await previews()).toEqual([
      { ...row, number: 1, picture: Buffer.from(pictureOf(1)) },
    ]);
    await store.previews.keep(hero.id, 2, pictureOf(2));
    expect(await previews()).toEqual([
      { ...row, number: 2, picture: Buffer.from(pictureOf(2)) },
    ]);
    await store.previews.noteFailure(hero.id, 3);
    expect(await previews()).toEqual([
      { ...row, number: 3, picture: null, failures: 1 },
    ]);
  });

  test("ends a deletion and a picture that cross, with nothing kept of it and neither failing", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    await publishIn(store, hero.id, () => first);

    // Where the deletion waits, it has removed the version already.
    const [deleted] = await crossing<unknown>(writesTo("loose_contents"), [
      () => store.prototypes.delete(hero.id, () => first.createdAt),
      () => store.previews.keep(hero.id, 1, pictureOf(1)),
      () => store.previews.noteFailure(hero.id, 1),
    ]);

    expect(deleted).toBe(true);
    expect(await previews()).toEqual([]);
  });

  test("stores of a version a picture or failures, and never both or neither", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    await publishIn(store, hero.id, () => first);
    const record = (picture: Uint8Array | null, failures: number) =>
      pool.query("INSERT INTO prototype_previews VALUES ($1, 1, $2, $3)", [
        hero.id,
        picture,
        failures,
      ]);
    const refused = { constraint: "prototype_previews_picture_or_failures" };

    await expect(record(pictureOf(1), 1)).rejects.toMatchObject(refused);
    await expect(record(null, 0)).rejects.toMatchObject(refused);
    await record(null, 1);
  });

  test("gives the id of a prototype to no other while its deletion is under way", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.spaces.insert(clients, owner, always);
    await store.prototypes.insert(hero, always);
    const again = { ...hero, spaceId: clients.slug };

    const ended = await crossing<unknown>(writesTo("deleted_prototypes"), [
      () => store.prototypes.delete(hero.id, () => first.createdAt),
      () => store.prototypes.insert(again, always),
    ]);

    expect(ended).toEqual([true, { ok: false, error: "prototype-id-taken" }]);
    expect(await store.prototypes.findById(hero.id)).toBeUndefined();
  });

  test("opens no prototype session at a prototype whose deletion is under way", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    const visit = unwrap(parseSessionId("a".repeat(64)));
    const arrival = unwrap(parsePrototypeSessionId("b".repeat(64)));
    await store.sessions.insert(visit, {
      email: viewer,
      openedAt: first.createdAt,
      lastSeenAt: first.createdAt,
    });

    const ended = await crossing<unknown>(writesTo("deleted_prototypes"), [
      () => store.prototypes.delete(hero.id, () => first.createdAt),
      () =>
        store.prototypeSessions.insert(arrival, {
          sessionId: visit,
          prototypeId: hero.id,
        }),
    ]);

    expect(ended).toEqual([true, { ok: false, error: "prototype-not-found" }]);
    expect(await store.prototypeSessions.find(arrival)).toBeUndefined();
  });

  test("leaves to a sweep under way the deletion it holds", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    await store.prototypes.delete(hero.id, () => first.createdAt);
    const removing = Promise.withResolvers<void>();
    const done = Promise.withResolvers<void>();

    const under = store.prototypes.sweep(first.createdAt, () => {
      removing.resolve();
      return done.promise;
    });
    await removing.promise;
    const other = await store.prototypes.sweep(first.createdAt, async () => {
      throw new Error("held by the sweep under way");
    });
    done.resolve();

    expect(other).toEqual({ swept: 0, failures: [] });
    expect(await under).toEqual({ swept: 1, failures: [] });
  });

  test.each([
    ["the deletion first, and claims nothing", true, [true, notFound]],
    [
      "the claim first, and deletes it with the prototype",
      false,
      [{ ok: true, value: undefined }, true],
    ],
  ])(
    "ends a deletion and a claim of contents that cross, %s",
    async (_, deletionFirst, expected) => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.prototypes.insert(hero, always);
      const writes = [
        () => store.prototypes.delete(hero.id, () => first.createdAt),
        () => store.versions.claim(hero.id, [A], first.createdAt),
      ];

      const ended = await crossing<unknown>(
        writesTo("loose_contents"),
        deletionFirst ? writes : writes.toReversed(),
      );

      expect(ended).toEqual(expected);
      expect(await loose()).toEqual([]);
    },
  );

  // A store where hero has a content that a sweep is due to remove, and a
  // sweep of it whose removal waits for the other write to end.
  async function dueForRemoval() {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    await store.versions.claim(hero.id, [A], first.createdAt);
    const other = Promise.withResolvers<void>();
    const removed: unknown[] = [];
    return {
      store,
      removed,
      sweep: () =>
        store.versions.sweep(sweepOf, async () => async (_, hashes) => {
          removed.push(hashes);
          await other.promise;
        }),
      // The other write, which the removal waits for.
      meanwhile<Written>(write: () => Promise<Written>) {
        return () => write().finally(other.resolve);
      },
    };
  }

  test("ends a sweep and a claim that cross, the sweep first: the content it says it is removing is not claimed", async () => {
    const { store, removed, sweep, meanwhile } = await dueForRemoval();

    const ended = await crossing<unknown>(writesTo("loose_contents"), [
      sweep,
      meanwhile(() => store.versions.claim(hero.id, [A], later)),
    ]);

    expect(ended).toEqual([
      { removed: 1, failures: [] },
      { ok: false, error: "removal-under-way" },
    ]);
    expect(removed).toEqual([[A]]);
    expect(await loose()).toEqual([]);
  });

  test("goes on with the other prototypes when the one a sweep waits for is deleted meanwhile", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    await store.prototypes.insert(pricing, always);
    await store.versions.claim(hero.id, [A], first.createdAt);
    await store.versions.claim(pricing.id, [A], first.createdAt);
    const removed: unknown[] = [];

    const ended = await crossing<unknown>(writesTo("deleted_prototypes"), [
      () => store.prototypes.delete(hero.id, () => first.createdAt),
      () =>
        store.versions.sweep(sweepOf, async () => async (id, hashes) => {
          removed.push([id, hashes]);
        }),
    ]);

    expect(ended).toEqual([true, { removed: 1, failures: [] }]);
    expect(removed).toEqual([[pricing.id, [A]]]);
  });

  test("ends a sweep and a claim that cross, the claim first: the sweep leaves the content claimed anew", async () => {
    const { store, removed, sweep, meanwhile } = await dueForRemoval();

    const ended = await crossing<unknown>(writesTo("loose_contents"), [
      meanwhile(() => store.versions.claim(hero.id, [A], later)),
      sweep,
    ]);

    expect(ended).toEqual([
      { ok: true, value: undefined },
      { removed: 0, failures: [] },
    ]);
    expect(removed).toEqual([]);
    expect(await loose()).toEqual([{ hash: A, since: later }]);
  });

  test("ends a sweep and a publication that cross, the sweep first: a version that names what it says it is removing is not stored", async () => {
    const { store, removed, sweep, meanwhile } = await dueForRemoval();

    const ended = await crossing<unknown>(writesTo("loose_contents"), [
      sweep,
      meanwhile(() => publishIn(store, hero.id, () => first)),
    ]);

    expect(ended).toEqual([
      { removed: 1, failures: [] },
      { ok: false, error: "files-missing" },
    ]);
    expect(removed).toEqual([[A]]);
    expect(await store.versions.latest(hero.id)).toBeUndefined();
  });

  test("ends a sweep and a publication that cross, the publication first: the sweep removes nothing of the version it stored", async () => {
    const { store, removed, sweep, meanwhile } = await dueForRemoval();

    const ended = await crossing<unknown>(writesTo("version_files"), [
      meanwhile(() => publishIn(store, hero.id, () => first)),
      sweep,
    ]);

    expect(ended).toEqual([
      { ok: true, value: first },
      { removed: 0, failures: [] },
    ]);
    expect(removed).toEqual([]);
    expect(await loose()).toEqual([]);
  });

  test("stores nothing of a publication that crosses the end of a removal it began before", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    await store.versions.claim(hero.id, [A], first.createdAt);
    const seen = await store.versions.removal(hero.id);
    if (seen === undefined) throw new Error("no prototype");
    const holder = await elsewhere.connect();
    await holder.query("BEGIN");

    // The sweep holds the prototype to forget what it removed, and waits
    // there. The publication then waits for the sweep.
    const swept = store.versions.sweep(sweepOf, async () => async () => {
      await holder.query(writesTo("loose_contents"));
    });
    await waiting(holder, 1);
    const published = store.versions.publish(hero.id, () => first, seen, 9);
    await waiting(holder, 2);
    await holder.query("ROLLBACK");
    holder.release();

    expect(await swept).toEqual({ removed: 1, failures: [] });
    expect(await published).toEqual({ ok: false, error: "files-missing" });
  });

  test("keeps no more versions than a prototype may when two publications cross", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    const publish = () =>
      publishIn(
        store,
        hero.id,
        (latest) => ({ ...first, number: (latest?.number ?? 0) + 1 }),
        1,
      );

    await crossing(writesTo("version_files"), [publish, publish]);

    expect(
      (await pool.query("SELECT number FROM prototype_versions")).rows,
    ).toEqual([{ number: 2 }]);
    expect((await pool.query("SELECT number FROM version_files")).rows).toEqual(
      [{ number: 2 }],
    );
  });

  // The owner of landing, where hero is, for the use cases.
  const command = { actor: owner, prototypeId: hero.id, files: [page] };
  const clock = { now: () => first.createdAt };

  test("fails a removal with what Postgres refused, and none of its values, when it cannot be told whether the contents are still its own", async () => {
    await open();
    let secret = "0 seconds";
    const store = postgresStore(
      postgresDatabase(pool),
      () => sql`now() + ${secret}::interval`,
    );
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    await store.versions.claim(hero.id, [A], first.createdAt);

    const swept = await store.versions.sweep(
      sweepOf,
      async () => async (_, __, held) => {
        secret = "p4ssw0rd";
        await held().finally(() => {
          secret = "0 seconds";
        });
      },
    );

    expect(swept).toEqual({
      removed: 0,
      failures: [expect.any(PostgresRefusal)],
    });
    expect(JSON.stringify(swept.failures)).not.toContain("p4ssw0rd");
    expect(String(swept.failures)).not.toContain("p4ssw0rd");
  });

  test("holds no connection while the storage removes contents", async () => {
    const found = await onOneConnection(async (store) => {
      await open();
      await store.spaces.insert(landing, owner, always);
      await store.prototypes.insert(hero, always);
      await store.versions.claim(hero.id, [A], first.createdAt);
      const meanwhile: unknown[] = [];
      const swept = await store.versions.sweep(
        sweepOf,
        async () => async () => {
          meanwhile.push(await store.prototypes.findById(hero.id));
        },
      );
      return { swept, meanwhile };
    });

    expect(found).toEqual({
      swept: { removed: 1, failures: [] },
      meanwhile: [hero],
    });
  });

  test("holds no connection while the storage is asked what a version being prepared lacks", async () => {
    const found = await onOneConnection(async (store) => {
      await open();
      await store.spaces.insert(landing, owner, always);
      await store.prototypes.insert(hero, always);
      const meanwhile: unknown[] = [];
      const prepare = prepareVersion({
        ...store,
        journal: { record: () => {} },
        files: {
          async missing() {
            meanwhile.push(await store.prototypes.findById(hero.id));
            return [];
          },
          uploadTarget: () => Promise.reject(new Error("nothing to upload")),
        },
        clock,
      });
      return { prepared: await prepare.execute(command), meanwhile };
    });

    expect(found).toEqual({
      prepared: { ok: true, value: [] },
      meanwhile: [hero],
    });
  });

  test("holds no connection while the storage is asked whether it has the contents of a version to publish", async () => {
    const found = await onOneConnection(async (store) => {
      await open();
      await store.spaces.insert(landing, owner, always);
      await store.prototypes.insert(hero, always);
      const meanwhile: unknown[] = [];
      const publish = publishVersion({
        ...store,
        journal: { record: () => {} },
        files: {
          async missing() {
            meanwhile.push(await store.prototypes.findById(hero.id));
            return [];
          },
        },
        clock,
      });
      return { published: await publish.execute(command), meanwhile };
    });

    expect(found).toEqual({
      published: { ok: true, value: first },
      meanwhile: [hero],
    });
  });

  test("writes down the instant of a deletion, asked for once it holds the prototype", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    const asked: string[] = [];

    await crossing(
      "SELECT FROM prototypes FOR UPDATE",
      [
        () =>
          store.prototypes.delete(hero.id, () => {
            asked.push("after the wait");
            return first.createdAt;
          }),
      ],
      () => asked.push("while it waits"),
    );

    expect(asked).toEqual(["while it waits", "after the wait"]);
    expect(
      (await pool.query("SELECT id, deleted_at FROM deleted_prototypes")).rows,
    ).toEqual([{ id: hero.id, deleted_at: first.createdAt }]);
  });

  // What holds the rows of the spaces, as a deletion of one does.
  const SPACES = "SELECT FROM spaces FOR UPDATE";

  test.each([
    [
      "the deletion first, and stores none",
      true,
      [true, { ok: false, error: "space-not-found" }],
    ],
    [
      "the addition first, and deletes it with the space",
      false,
      [{ ok: true, value: undefined }, true],
    ],
  ])(
    "ends the deletion of a space and an addition to it that cross, %s",
    async (_, deletionFirst, expected) => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      const writes = [
        () => store.spaces.delete(landing.slug, () => first.createdAt),
        () => store.prototypes.insert(hero, always),
      ];

      const ended = await crossing<unknown>(
        SPACES,
        deletionFirst ? writes : writes.toReversed(),
      );

      expect(ended).toEqual(expected);
      expect(await store.prototypes.findById(hero.id)).toBeUndefined();
      expect(
        (await pool.query("SELECT id FROM deleted_prototypes")).rows,
      ).toEqual(deletionFirst ? [] : [{ id: hero.id }]);
    },
  );

  test("ends the deletion of a space and a change of its access that cross, with nobody left to view it", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);

    const ended = await crossing<unknown>(SPACES, [
      () => store.spaces.delete(landing.slug, () => first.createdAt),
      () =>
        store.access.update(landing.slug, (current) => ({
          ok: true,
          value: { ...current, viewers: new Set([viewer]) },
        })),
    ]);

    expect(ended).toEqual([true, { ok: false, error: "space-not-found" }]);
    expect((await pool.query("SELECT FROM space_viewers")).rows).toEqual([]);
  });

  test("ends the deletion of a space and another name given to it that cross, with no space left", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);

    const ended = await crossing<unknown>(SPACES, [
      () => store.spaces.delete(landing.slug, () => first.createdAt),
      () => store.spaces.rename(landing.slug, clients.name),
    ]);

    expect(ended).toEqual([true, false]);
    expect(await store.spaces.findBySlugs([landing.slug])).toEqual([]);
  });

  test.each([
    ["the space first", true, [true, false]],
    ["the prototype first", false, [true, true]],
  ])(
    "ends the deletion of a space and of one of its prototypes that cross, %s, with the files left to remove once",
    async (_, spaceFirst, expected) => {
      const store = await open();
      await store.spaces.insert(landing, owner, always);
      await store.prototypes.insert(hero, always);
      await store.prototypes.insert(pricing, always);
      const writes = [
        () => store.spaces.delete(landing.slug, () => first.createdAt),
        () => store.prototypes.delete(hero.id, () => first.createdAt),
      ];

      const ended = await crossing<unknown>(
        SPACES,
        spaceFirst ? writes : writes.toReversed(),
      );

      expect(ended).toEqual(expected);
      expect(
        (await pool.query("SELECT id FROM deleted_prototypes ORDER BY id"))
          .rows,
      ).toEqual([{ id: hero.id }, { id: pricing.id }]);
    },
  );

  test("ends the deletion of a space and a publication in it that cross, with no version left", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);

    const [deleted, published] = await crossing<unknown>(
      writesTo("version_files"),
      [
        () => store.spaces.delete(landing.slug, () => first.createdAt),
        () => publishIn(store, hero.id, () => first),
      ],
    );

    expect(deleted).toBe(true);
    expect([{ ok: true, value: first }, notFound]).toContainEqual(published);
    expect(await store.versions.latest(hero.id)).toBeUndefined();
    expect((await pool.query("SELECT FROM prototype_versions")).rows).toEqual(
      [],
    );
  });

  test("opens no prototype session at a prototype of a space whose deletion is under way", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    const visit = unwrap(parseSessionId("a".repeat(64)));
    const arrival = unwrap(parsePrototypeSessionId("b".repeat(64)));
    await store.sessions.insert(visit, {
      email: viewer,
      openedAt: first.createdAt,
      lastSeenAt: first.createdAt,
    });

    const ended = await crossing<unknown>(writesTo("deleted_prototypes"), [
      () => store.spaces.delete(landing.slug, () => first.createdAt),
      () =>
        store.prototypeSessions.insert(arrival, {
          sessionId: visit,
          prototypeId: hero.id,
        }),
    ]);

    expect(ended).toEqual([true, { ok: false, error: "prototype-not-found" }]);
    expect(await store.prototypeSessions.find(arrival)).toBeUndefined();
  });

  test("writes down the instant of the deletion of a space, asked for once it holds its prototypes", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    const asked: string[] = [];

    await crossing(
      "SELECT FROM prototypes FOR UPDATE",
      [
        () =>
          store.spaces.delete(landing.slug, () => {
            asked.push("after the wait");
            return first.createdAt;
          }),
      ],
      () => asked.push("while it waits"),
    );

    expect(asked).toEqual(["while it waits", "after the wait"]);
    expect(
      (await pool.query("SELECT id, deleted_at FROM deleted_prototypes")).rows,
    ).toEqual([{ id: hero.id, deleted_at: first.createdAt }]);
  });

  // Two sessions that are over, and for each what depends on it: a
  // prototype session at hero and a pass. What depends on the second is
  // stored first, so that the two are met in one order from the sessions
  // and in the other on their own.
  async function overWithDependents(store: Store) {
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    const [one, two] = ["a", "b"].map((digit) =>
      unwrap(parseSessionId(digit.repeat(64))),
    );
    if (one === undefined || two === undefined) throw new Error("no session");
    // Stored against the order of their ids.
    for (const session of [two, one]) {
      await store.sessions.insert(session, {
        email: viewer,
        openedAt: first.createdAt,
        lastSeenAt: first.createdAt,
      });
    }
    const dependents = [
      { session: two, digit: "c" },
      { session: one, digit: "d" },
    ];
    for (const { session, digit } of dependents) {
      await store.prototypeSessions.insert(
        unwrap(parsePrototypeSessionId(digit.repeat(64))),
        { sessionId: session, prototypeId: hero.id },
      );
      await store.passes.insert(unwrap(parsePassId(digit.repeat(64))), {
        sessionId: session,
        prototypeId: hero.id,
        challenge: unwrap(parsePassChallenge("e".repeat(64))),
        issuedAt: first.createdAt,
      });
    }
    const dead = { openedAt: first.createdAt, lastSeenAt: first.createdAt };
    return { dead, firstStored: "c".repeat(64), lowest: one };
  }

  test.each([
    [
      "the deletion of a prototype they came to",
      "prototype_sessions",
      (store: Store) => store.prototypes.delete(hero.id, () => first.createdAt),
    ],
    [
      "the deletion of the space of a prototype they came to",
      "prototype_sessions",
      (store: Store) =>
        store.spaces.delete(landing.slug, () => first.createdAt),
    ],
    [
      "the end of the passes they were issued",
      "passes",
      (store: Store) => store.passes.deleteIssuedBy(first.createdAt),
    ],
  ])(
    "ends the end of the sessions that are over and %s that cross, neither waiting for the other for ever",
    async (_, table, other) => {
      const store = await open();
      const { dead, firstStored } = await overWithDependents(store);

      await crossing<unknown>(
        `SELECT FROM ${table} WHERE id = '${firstStored}' FOR UPDATE`,
        [() => other(store), () => store.sessions.deleteDead(dead)],
      );

      expect((await pool.query("SELECT FROM sessions")).rows).toEqual([]);
      expect((await pool.query(`SELECT FROM ${table}`)).rows).toEqual([]);
    },
  );

  test.each([
    ["the deletion first", true],
    ["the end of the sessions first", false],
  ])(
    "has the end of the sessions that are over and the deletion of a prototype they came to hold the sessions in one order, %s",
    async (_, deletionFirst) => {
      const store = await open();
      const { dead, lowest } = await overWithDependents(store);
      const writes = [
        () => store.prototypes.delete(hero.id, () => first.createdAt),
        () => store.sessions.deleteDead(dead),
      ];

      // Whichever holds the other session first would have the two wait
      // for each other once this one is let go.
      await crossing<unknown>(
        `SELECT FROM sessions WHERE id = '${lowest}' FOR UPDATE`,
        deletionFirst ? writes : writes.toReversed(),
      );

      expect((await pool.query("SELECT FROM sessions")).rows).toEqual([]);
      expect(await store.prototypes.findById(hero.id)).toBeUndefined();
    },
  );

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

    await publishIn(store, hero.id, () => first);

    expect(
      await postgresStore(postgresDatabase(elsewhere)).versions.latest(hero.id),
    ).toEqual(first);
  });

  test("stores none of a publication that fails, and goes on working", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    const failure = new Error("next failed");

    const failed = publishIn(store, hero.id, () => {
      throw failure;
    });

    await expect(failed).rejects.toBe(failure);
    expect(await store.versions.latest(hero.id)).toBeUndefined();
    expect(await publishIn(store, hero.id, () => first)).toEqual({
      ok: true,
      value: first,
    });
  });

  test("stores for a version no client of an address longer than the domain takes", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    await publishIn(store, hero.id, () => first);
    const record = (client: string) =>
      pool.query("UPDATE prototype_versions SET client = $1", [client]);
    const longest = "https://agent.example/".padEnd(2048, "c");

    await expect(record(`${longest}c`)).rejects.toMatchObject({
      constraint: "prototype_versions_client_length",
    });
    await record(longest);

    expect((await store.versions.latest(hero.id))?.client).toBe(longest);
  });

  test("still reads a space and a prototype that were stored with a name that shows nothing", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    await pool.query("UPDATE spaces SET name = U&'\\200B'");
    await pool.query("UPDATE prototypes SET label = U&'\\200B'");

    expect(await store.spaces.findBySlugs([landing.slug])).toEqual([
      { ...landing, name: "\u200b" },
    ]);
    expect(await store.prototypes.findBySpace(landing.slug)).toEqual([
      { ...hero, label: "\u200b" },
    ]);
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
