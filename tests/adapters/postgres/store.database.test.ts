import { Pool, type PoolClient } from "pg";
import { afterAll, describe, expect, inject, test, vi } from "vitest";
import { postgresDatabase } from "../../../src/adapters/postgres/database.ts";
import { StoredDataError } from "../../../src/adapters/postgres/row.ts";
import { postgresStore } from "../../../src/adapters/postgres/store.ts";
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
import { prototypeRepositoryContract } from "../../contracts/prototype-repository.ts";
import { prototypeSessionRepositoryContract } from "../../contracts/prototype-session-repository.ts";
import { prototypeVersionRepositoryContract } from "../../contracts/prototype-version-repository.ts";
import { sessionRepositoryContract } from "../../contracts/session-repository.ts";
import { spaceAccessRepositoryContract } from "../../contracts/space-access-repository.ts";
import { spaceRepositoryContract } from "../../contracts/space-repository.ts";
import {
  ALL,
  always,
  clients,
  guest,
  held,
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
       deleted_prototypes, loose_contents`,
  );
  // A pool opens its connections as it goes, and a first connection that is
  // already open would be done before the others start. With all of them
  // open, as many of the things a test does at once do start at once.
  await Promise.all(
    Array.from({ length: CONNECTIONS }, () => pool.query("SELECT 1")),
  );
  return postgresStore(postgresDatabase(pool));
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

const site = unwrap(
  parseManifest([{ path: "index.html", hash: "a".repeat(64), size: 120 }]),
);
const first = {
  prototypeId: hero.id,
  number: 1,
  files: site,
  createdAt: new Date("2026-03-01T08:30:00Z"),
};

const notFound = { ok: false, error: "prototype-not-found" };
const A = unwrap(parseContentHash("a".repeat(64)));
const later = new Date(first.createdAt.getTime() + 1);

// What the database has written down for the sweep.
async function loose() {
  const { rows } = await pool.query("SELECT hash, since FROM loose_contents");
  return rows;
}

// A sweep of the contents of hero that is under way: it holds the
// prototype until done is resolved. waits resolves once as many of the
// things started since wait for a lock.
async function sweepingHero(store: Store) {
  const removing = Promise.withResolvers<void>();
  const done = Promise.withResolvers<void>();
  const swept = store.versions.sweep(first.createdAt, () => {
    removing.resolve();
    return done.promise;
  });
  await removing.promise;
  return {
    swept,
    done,
    async waits(count: number) {
      const asker = await elsewhere.connect();
      try {
        await waiting(asker, count);
      } finally {
        asker.release();
      }
    },
  };
}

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
        () => store.versions.publish(hero.id, () => first, held, ALL),
      ],
    );

    expect(deleted).toBe(true);
    expect([{ ok: true, value: first }, notFound]).toContainEqual(published);
    expect(await store.prototypes.findById(hero.id)).toBeUndefined();
    expect(await store.versions.latest(hero.id)).toBeUndefined();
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

    expect(other).toBe(0);
    expect(await under).toBe(1);
  });

  test.each([
    ["the deletion first, and claims nothing", true, [true, false]],
    ["the claim first, and deletes it with the prototype", false, [true, true]],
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

  test("has a claim wait for the sweep that holds its prototype, and stay written down", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    await store.versions.claim(hero.id, [A], first.createdAt);
    const { swept, done, waits } = await sweepingHero(store);

    const claimed = store.versions.claim(hero.id, [A], later);
    await waits(1);
    done.resolve();

    expect(await swept).toBe(1);
    expect(await claimed).toBe(true);
    expect(await loose()).toEqual([{ hash: A, since: later }]);
  });

  test("has a publication wait for the sweep that holds its prototype before it asks whether its contents are held", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    await store.versions.claim(hero.id, [A], first.createdAt);
    const { swept, done, waits } = await sweepingHero(store);
    const steps: string[] = [];

    const published = store.versions.publish(
      hero.id,
      () => first,
      async () => {
        steps.push("asked whether held");
        return false;
      },
      ALL,
    );
    await waits(1);
    steps.push("the sweep ends");
    done.resolve();

    expect(await published).toEqual({ ok: false, error: "files-missing" });
    expect(await swept).toBe(1);
    expect(steps).toEqual(["the sweep ends", "asked whether held"]);
  });

  test("leaves to a sweep under way the prototype whose contents it holds", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    await store.versions.claim(hero.id, [A], first.createdAt);
    const { swept, done } = await sweepingHero(store);

    const other = await store.versions.sweep(first.createdAt, async () => {
      throw new Error("held by the sweep under way");
    });
    done.resolve();

    expect(other).toBe(0);
    expect(await swept).toBe(1);
  });

  test("keeps no more versions than a prototype may when two publications cross", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    const publish = () =>
      store.versions.publish(
        hero.id,
        (latest) => ({ ...first, number: (latest?.number ?? 0) + 1 }),
        held,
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
        () => store.versions.publish(hero.id, () => first, held, ALL),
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

    await store.versions.publish(hero.id, () => first, held, ALL);

    expect(
      await postgresStore(postgresDatabase(elsewhere)).versions.latest(hero.id),
    ).toEqual(first);
  });

  test("stores none of a publication that fails, and goes on working", async () => {
    const store = await open();
    await store.spaces.insert(landing, owner, always);
    await store.prototypes.insert(hero, always);
    const failure = new Error("next failed");

    const failed = store.versions.publish(
      hero.id,
      () => {
        throw failure;
      },
      held,
      ALL,
    );

    await expect(failed).rejects.toBe(failure);
    expect(await store.versions.latest(hero.id)).toBeUndefined();
    expect(
      await store.versions.publish(hero.id, () => first, held, ALL),
    ).toEqual({ ok: true, value: first });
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
