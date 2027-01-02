import { createHash } from "node:crypto";
import type {
  AccessProposalRepository,
  AgentAllowanceRepository,
  AgentGrantRepository,
  AuthorizationRecords,
  PassRepository,
  PreviewRepository,
  PrototypeFileStore,
  PrototypeRepository,
  PrototypeSessionRepository,
  PrototypeVersionRepository,
  PublishingTicketRepository,
  SecurityJournal,
  SessionRepository,
  SpaceAccessRepository,
  SpaceRepository,
} from "../../src/application/ports/driven.ts";
import type { SecurityEvent } from "../../src/application/ports/security-event.ts";
import type { UploadTarget } from "../../src/application/ports/upload.ts";
import {
  canViewPrototype,
  foundSpaceAccess,
  type Role,
  roleOf,
  type SpaceAccess,
} from "../../src/domain/access.ts";
import type { Holdings } from "../../src/domain/listed-space.ts";
import type { Pass, PassId } from "../../src/domain/pass.ts";
import type { PreviewPicture } from "../../src/domain/preview.ts";
import {
  newestFirst,
  type Prototype,
  type PrototypeId,
} from "../../src/domain/prototype.ts";
import type {
  PrototypeSession,
  PrototypeSessionId,
  Session,
  SessionId,
} from "../../src/domain/session.ts";
import type { Space, SpaceSlug } from "../../src/domain/space.ts";
import {
  type ContentHash,
  type LatestVersion,
  lastPublishedFirst,
  type PrototypeVersion,
  type VersionSummary,
} from "../../src/domain/version.ts";
import { inMemoryAgentAllowances } from "./in-memory-agent-allowances.ts";
import { inMemoryAgentGrants } from "./in-memory-agent-grants.ts";

type StoredContent = { readonly hash: string; readonly size: number };

type StoredSpace = { readonly space: Space; access: SpaceAccess };

// One store behind every repository, so use cases see each other's writes.
// What a list of versions tells of one.
function summaryOf(version: PrototypeVersion): VersionSummary {
  const sizes = [...version.files.values()].map(({ size }) => size);
  return {
    number: version.number,
    createdAt: version.createdAt,
    client: version.client,
    files: sizes.length,
    size: sizes.reduce((sum, size) => sum + size, 0),
  };
}

export function inMemoryStore(
  seed: {
    readonly spaces?: readonly StoredSpace[];
    readonly prototypes?: readonly Prototype[];
  } = {},
  // The clock that ends what agents were given.
  now: () => Date = () => new Date(),
): {
  readonly spaces: SpaceRepository;
  readonly access: SpaceAccessRepository;
  readonly prototypes: PrototypeRepository;
  readonly files: PrototypeFileStore;
  readonly versions: PrototypeVersionRepository;
  readonly previews: PreviewRepository;
  readonly sessions: SessionRepository;
  readonly prototypeSessions: PrototypeSessionRepository;
  readonly passes: PassRepository;
  readonly authorization: AuthorizationRecords;
  readonly agentGrants: AgentGrantRepository;
  readonly publishingTickets: PublishingTicketRepository;
  readonly accessProposals: AccessProposalRepository;
  readonly agentAllowances: AgentAllowanceRepository;
  // What the installation decides: here, that a prototype may be public.
  readonly publicLinks: boolean;
  readonly journal: SecurityJournal;
  // What the journal was told, the first first.
  readonly events: readonly SecurityEvent[];
  // The picture of each prototype that has one, and of which version.
  readonly pictures: () => ReadonlyMap<
    PrototypeId,
    { readonly number: number; readonly picture: PreviewPicture }
  >;
  // Stands for the authorization server, once a person allowed a client.
  readonly allow: ReturnType<typeof inMemoryAgentGrants>["allow"];
  // Stands for the browser sending one content to storage, which works out
  // the hash and the size itself.
  readonly upload: (
    prototypeId: PrototypeId,
    content: StoredContent,
    bytes?: Uint8Array<ArrayBuffer>,
  ) => void;
  // Stands for the browser sending bytes to an upload target. Tells whether
  // storage took them.
  readonly send: (target: UploadTarget, bytes: Uint8Array) => Promise<boolean>;
  // Makes that many milliseconds go by for what sweeps are removing.
  readonly age: (milliseconds: number) => void;
} {
  const events: SecurityEvent[] = [];
  const stored = new Map<SpaceSlug, StoredSpace>(
    (seed.spaces ?? []).map((entry) => [entry.space.slug, { ...entry }]),
  );
  const prototypes = [...(seed.prototypes ?? [])];
  // Deleted prototypes whose files are still to be removed, and since when.
  const deleted = new Map<PrototypeId, Date>();
  const uploaded = new Map<string, Uint8Array<ArrayBuffer>>();
  const keyOf = (prototypeId: PrototypeId, { hash, size }: StoredContent) =>
    `${prototypeId}/${hash}/${size}`;
  const at = ({ url }: UploadTarget) => url.slice("memory:".length);
  const targetOf = (
    prototypeId: PrototypeId,
    content: StoredContent,
  ): UploadTarget => ({
    url: `memory:${keyOf(prototypeId, content)}`,
    method: "PUT",
    headers: {},
  });
  // What storage does of bytes sent to a target: whether it took them.
  function take(target: UploadTarget, bytes: Uint8Array): boolean {
    const key = at(target);
    const hash = createHash("sha256").update(bytes).digest("hex");
    const taken =
      key.endsWith(`/${hash}/${bytes.length}`) && !uploaded.has(key);
    if (taken) uploaded.set(key, new Uint8Array(bytes));
    return taken;
  }
  // The versions of each prototype, the latest last.
  const versions = new Map<PrototypeId, PrototypeVersion[]>();
  // What is known of how each prototype looks: of one of its versions.
  type Preview = {
    number: number;
    picture: PreviewPicture | undefined;
    failures: number;
  };
  const previews = new Map<PrototypeId, Preview>();
  const holdsVersion = (prototypeId: PrototypeId, number: number) =>
    (versions.get(prototypeId) ?? []).some((each) => each.number === number);
  function latestOf(prototypeId: PrototypeId): LatestVersion | undefined {
    const latest = versions.get(prototypeId)?.at(-1);
    if (latest === undefined) return undefined;
    const { number, createdAt } = latest;
    const known = previews.get(prototypeId);
    const pictured = known?.number === number && known.picture !== undefined;
    return { number, createdAt, pictured };
  }
  // What storage does of a picture when its version goes.
  function forgetPreview(prototypeId: PrototypeId) {
    const known = previews.get(prototypeId);
    if (known !== undefined && !holdsVersion(prototypeId, known.number)) {
      previews.delete(prototypeId);
    }
  }
  // The contents the sweep is to look at for each prototype: since when,
  // and which sweep is removing it since when, by the clock of this store,
  // which only age moves.
  type Loose = { since: Date; removing?: { by: symbol; since: number } };
  let clock = 0;
  const loose = new Map<PrototypeId, Map<ContentHash, Loose>>();
  const looseOf = (prototypeId: PrototypeId) =>
    loose.get(prototypeId) ?? new Map<ContentHash, Loose>();
  function loosen(
    prototypeId: PrototypeId,
    hashes: Iterable<ContentHash>,
    since: Date,
  ) {
    const known = looseOf(prototypeId);
    for (const hash of hashes) {
      const already = known.get(hash);
      known.set(hash, {
        ...already,
        since:
          already !== undefined && already.since > since
            ? already.since
            : since,
      });
    }
    loose.set(prototypeId, known);
  }
  const removing = (prototypeId: PrototypeId, hashes: Iterable<ContentHash>) =>
    [...hashes].some(
      (hash) => looseOf(prototypeId).get(hash)?.removing !== undefined,
    );
  // What tells the removals of a prototype apart: no two prototypes ever
  // have the same.
  let removals = 0n;
  const removal = new Map<PrototypeId, bigint>();
  function removalOf(prototypeId: PrototypeId) {
    const known = removal.get(prototypeId);
    if (known !== undefined) return known;
    removals += 1n;
    removal.set(prototypeId, removals);
    return removals;
  }
  const sessions = new Map<SessionId, Session>();
  const prototypeSessions = new Map<PrototypeSessionId, PrototypeSession>();
  const passes = new Map<PassId, Pass>();
  const agents = inMemoryAgentGrants({
    now,
    holds: (id) => prototypes.some((prototype) => prototype.id === id),
  });
  // What storage does of itself when a session goes.
  function end(sessionId: SessionId) {
    sessions.delete(sessionId);
    for (const [id, pass] of passes) {
      if (pass.sessionId === sessionId) passes.delete(id);
    }
    for (const [id, session] of prototypeSessions) {
      if (session.sessionId === sessionId) prototypeSessions.delete(id);
    }
  }
  // What storage does of a prototype that is deleted at an instant.
  function remove(prototype: Prototype, at: Date) {
    const { id } = prototype;
    prototypes.splice(prototypes.indexOf(prototype), 1);
    const entry = stored.get(prototype.spaceId);
    if (entry !== undefined) {
      const shares = new Map(entry.access.prototypeViewers);
      shares.delete(id);
      entry.access = { ...entry.access, prototypeViewers: shares };
    }
    versions.delete(id);
    forgetPreview(id);
    loose.delete(id);
    removal.delete(id);
    for (const [held, session] of prototypeSessions) {
      if (session.prototypeId === id) prototypeSessions.delete(held);
    }
    agents.forget(id);
    deleted.set(id, at);
  }
  return {
    events,
    journal: { record: (event) => void events.push(event) },
    spaces: {
      async insert(space, owner, mayFound) {
        const owned = [...stored.values()].filter(
          ({ access }) => access.owner === owner,
        );
        if (!mayFound(owned.length)) {
          return { ok: false, error: "too-many-spaces" };
        }
        if (stored.has(space.slug)) return { ok: false, error: "slug-taken" };
        stored.set(space.slug, { space, access: foundSpaceAccess(owner) });
        return { ok: true, value: undefined };
      },
      findBySlugs: async (slugs) =>
        [...new Set(slugs)].flatMap((slug) => stored.get(slug)?.space ?? []),
      async rename(slug, name) {
        const entry = stored.get(slug);
        if (entry === undefined) return false;
        stored.set(slug, { ...entry, space: { ...entry.space, name } });
        return true;
      },
      async delete(slug, now) {
        if (!stored.has(slug)) return false;
        const at = now();
        for (const prototype of prototypes.filter((p) => p.spaceId === slug)) {
          remove(prototype, at);
        }
        stored.delete(slug);
        return true;
      },
    },
    access: {
      find: async (slug) => stored.get(slug)?.access,
      async update(slug, change) {
        const entry = stored.get(slug);
        if (entry === undefined) return { ok: false, error: "space-not-found" };
        const changed = change(entry.access);
        if (!changed.ok) return changed;
        const { viewers, prototypeViewers } = changed.value;
        const held = (id: PrototypeId) =>
          prototypes.some((p) => p.id === id && p.spaceId === slug);
        const shared = [...prototypeViewers].flatMap(([id, emails]) =>
          emails.size > 0 ? [id] : [],
        );
        if (!shared.every(held)) {
          return { ok: false, error: "prototype-not-found" };
        }
        entry.access = { owner: entry.access.owner, viewers, prototypeViewers };
        return { ok: true, value: undefined };
      },
      async rolesOf(email) {
        const roles = new Map<SpaceSlug, Role>();
        for (const [slug, { access }] of stored) {
          const role = roleOf(access, email);
          if (role !== undefined) roles.set(slug, role);
        }
        return roles;
      },
      async sharedWith(email) {
        const shared = [...stored].filter(
          ([, { access }]) =>
            access.owner !== email &&
            (access.viewers.has(email) ||
              access.prototypeViewers
                .values()
                .some((viewers) => viewers.has(email))),
        );
        return new Set(shared.map(([slug]) => slug));
      },
      async viewableBy(email, pictures) {
        const held = new Map<SpaceSlug, Holdings>();
        for (const [slug, { access }] of stored) {
          const viewed = prototypes.filter(
            (p) => p.spaceId === slug && canViewPrototype(access, p.id, email),
          );
          if (viewed.length === 0) continue;
          const shown = lastPublishedFirst(
            newestFirst(viewed),
            ({ id }) => latestOf(id)?.createdAt,
          ).map(({ id }) => ({ id, latest: latestOf(id) }));
          const last = shown[0]?.latest?.createdAt;
          held.set(slug, {
            prototypes: viewed.length,
            madePublic: viewed.filter(({ openTo }) => openTo.kind === "anyone")
              .length,
            published: last && {
              last,
              pictured: shown
                .filter(({ latest }) => latest?.pictured)
                .slice(0, pictures)
                .map(({ id }) => id),
            },
          });
        }
        return held;
      },
    },
    prototypes: {
      async insert(prototype, mayAdd) {
        if (!stored.has(prototype.spaceId)) {
          return { ok: false, error: "space-not-found" };
        }
        const held = prototypes.filter((p) => p.spaceId === prototype.spaceId);
        if (!mayAdd(held.length)) {
          return { ok: false, error: "too-many-prototypes" };
        }
        const taken =
          deleted.has(prototype.id) ||
          prototypes.some((p) => p.id === prototype.id);
        if (taken) return { ok: false, error: "prototype-id-taken" };
        prototypes.push(prototype);
        return { ok: true, value: undefined };
      },
      findById: async (id) => prototypes.find((p) => p.id === id),
      findBySpace: async (space) =>
        prototypes.filter((p) => p.spaceId === space),
      async open(id, owner, openTo) {
        const at = prototypes.findIndex(
          (p) =>
            p.id === id &&
            stored.get(p.spaceId)?.access.owner === owner &&
            p.openTo.kind !== openTo.kind,
        );
        const found = prototypes[at];
        if (found === undefined) return false;
        prototypes[at] = { ...found, openTo };
        return true;
      },
      async sweep(deletedBy, remove) {
        const due = [...deleted]
          .filter(([, at]) => at <= deletedBy)
          .sort(([, a], [, b]) => a.getTime() - b.getTime());
        let swept = 0;
        const failures: unknown[] = [];
        for (const [id] of due) {
          try {
            await remove(id);
          } catch (failure) {
            failures.push(failure);
            continue;
          }
          deleted.delete(id);
          swept += 1;
        }
        return { swept, failures };
      },
      async delete(id, now) {
        const prototype = prototypes.find((p) => p.id === id);
        if (prototype === undefined) return false;
        remove(prototype, now());
        return true;
      },
    },
    files: {
      missing: async (prototypeId, contents) =>
        contents.filter(
          (content) => !uploaded.has(keyOf(prototypeId, content)),
        ),
      uploadTarget: async (prototypeId, content) =>
        targetOf(prototypeId, content),
      async send(prototypeId, uploads) {
        for (const { content, bytes } of uploads) {
          const target = targetOf(prototypeId, content);
          if (!take(target, bytes) && !uploaded.has(at(target))) {
            throw new Error("content not taken");
          }
        }
      },
      async removeAll(prototypeId) {
        for (const key of uploaded.keys()) {
          if (key.startsWith(`${prototypeId}/`)) uploaded.delete(key);
        }
      },
      async remove(prototypeId, hashes, maySend) {
        // A lot is one content here.
        for (const hash of hashes) {
          if (!(await maySend())) throw new Error("out of time");
          for (const key of uploaded.keys()) {
            if (key.startsWith(`${prototypeId}/${hash}/`)) uploaded.delete(key);
          }
        }
      },
      async read(prototypeId, content) {
        const bytes = uploaded.get(keyOf(prototypeId, content));
        if (bytes === undefined) throw new Error("content not held");
        return new Blob([bytes]).stream();
      },
    },
    versions: {
      latest: async (prototypeId) => versions.get(prototypeId)?.at(-1),
      recent: async (prototypeId, most) =>
        (versions.get(prototypeId) ?? [])
          .toReversed()
          .slice(0, most)
          .map(summaryOf),
      latestOfEach: async (prototypeIds) =>
        new Map(
          prototypeIds.flatMap((id) => {
            const latest = latestOf(id);
            return latest === undefined ? [] : [[id, latest] as const];
          }),
        ),
      async claim(prototypeId, hashes, from) {
        if (!prototypes.some((p) => p.id === prototypeId)) {
          return { ok: false, error: "prototype-not-found" };
        }
        if (removing(prototypeId, hashes)) {
          return { ok: false, error: "removal-under-way" };
        }
        loosen(prototypeId, hashes, from);
        return { ok: true, value: undefined };
      },
      removal: async (prototypeId) =>
        prototypes.some((p) => p.id === prototypeId)
          ? removalOf(prototypeId)
          : undefined,
      async publish(prototypeId, next, seen, keep) {
        if (!prototypes.some((p) => p.id === prototypeId)) {
          return { ok: false, error: "prototype-not-found" };
        }
        const stored = versions.get(prototypeId) ?? [];
        const latest = stored.at(-1);
        const version = next(latest);
        if (version.number === latest?.number) {
          return { ok: true, value: version };
        }
        const hashes = [...version.files.values()].map(({ hash }) => hash);
        if (removalOf(prototypeId) !== seen || removing(prototypeId, hashes)) {
          return { ok: false, error: "files-missing" };
        }
        const all = [...stored, version];
        const kept = all.filter((each) => each.number > version.number - keep);
        versions.set(prototypeId, kept);
        forgetPreview(prototypeId);
        const dropped = all
          .filter((each) => !kept.includes(each))
          .flatMap((each) => [...each.files.values()]);
        loosen(
          prototypeId,
          dropped.map(({ hash }) => hash),
          version.createdAt,
        );
        return { ok: true, value: version };
      },
      async sweep({ claimedBy, sendTime, removalTime }, begin) {
        let removed = 0;
        const failures: unknown[] = [];
        for (const [prototypeId, known] of [...loose]) {
          const remove = await begin();
          const by = Symbol("removal");
          const used = new Set(
            (versions.get(prototypeId) ?? []).flatMap((version) =>
              [...version.files.values()].map(({ hash }) => hash),
            ),
          );
          const due = [...known]
            .filter(([, { since, removing }]) =>
              removing === undefined
                ? since <= claimedBy
                : clock - removing.since >= removalTime,
            )
            .map(([hash]) => hash);
          const unused = due.filter((hash) => !used.has(hash));
          for (const hash of due) {
            const written = known.get(hash);
            if (written === undefined || used.has(hash)) known.delete(hash);
            else
              known.set(hash, { ...written, removing: { by, since: clock } });
          }
          if (unused.length === 0) continue;
          // Those still this sweep's to remove, for less than a time.
          const still = (time = Number.POSITIVE_INFINITY) =>
            unused.filter((hash) => {
              const removing = looseOf(prototypeId).get(hash)?.removing;
              return removing?.by === by && clock - removing.since < time;
            });
          try {
            await remove(
              prototypeId,
              unused,
              async () => still(sendTime).length === unused.length,
            );
          } catch (failure) {
            if (still().length > 0) failures.push(failure);
            continue;
          }
          // Unless another sweep took them over, or the prototype went.
          const left = looseOf(prototypeId);
          for (const hash of unused) {
            if (left.get(hash)?.removing?.by === by) left.delete(hash);
          }
          if (removal.delete(prototypeId)) removalOf(prototypeId);
          removed += unused.length;
        }
        return { removed, failures };
      },
    },
    previews: {
      missing: async (tries) =>
        [...versions]
          .flatMap(([, all]) => all.slice(-1))
          .filter(({ prototypeId, number }) => {
            const known = previews.get(prototypeId);
            if (known?.number !== number) return true;
            return known.picture === undefined && known.failures < tries;
          })
          .toSorted(
            (a, b) =>
              b.createdAt.getTime() - a.createdAt.getTime() ||
              a.prototypeId.localeCompare(b.prototypeId),
          )
          .map(({ prototypeId }) => prototypeId),
      async keep(prototypeId, number, picture) {
        const known = previews.get(prototypeId)?.number ?? 0;
        if (!holdsVersion(prototypeId, number) || known > number) return;
        previews.set(prototypeId, { number, picture, failures: 0 });
      },
      async noteFailure(prototypeId, number) {
        const known = previews.get(prototypeId);
        if (!holdsVersion(prototypeId, number)) return;
        if (known !== undefined && known.number > number) return;
        const same = known?.number === number ? known : undefined;
        if (same?.picture !== undefined) return;
        const failures = (same?.failures ?? 0) + 1;
        previews.set(prototypeId, { number, picture: undefined, failures });
      },
      async find(prototypeId, number) {
        const known = previews.get(prototypeId);
        return known?.number === number ? known.picture : undefined;
      },
    },
    pictures: () =>
      new Map(
        [...previews].flatMap(([id, { number, picture }]) =>
          picture === undefined ? [] : [[id, { number, picture }] as const],
        ),
      ),
    sessions: {
      async insert(id, session) {
        if (sessions.has(id)) throw new Error("session id taken");
        sessions.set(id, session);
      },
      find: async (id) => sessions.get(id),
      async noteSeen(id, at, staleSince) {
        const session = sessions.get(id);
        if (session !== undefined && session.lastSeenAt <= staleSince) {
          sessions.set(id, { ...session, lastSeenAt: at });
        }
      },
      async delete(id) {
        end(id);
      },
      async deleteDead(since) {
        for (const [id, session] of sessions) {
          if (
            session.openedAt <= since.openedAt ||
            session.lastSeenAt <= since.lastSeenAt
          ) {
            end(id);
          }
        }
      },
    },
    prototypeSessions: {
      async insert(id, session) {
        if (!sessions.has(session.sessionId)) {
          return { ok: false, error: "session-not-found" };
        }
        if (!prototypes.some((p) => p.id === session.prototypeId)) {
          return { ok: false, error: "prototype-not-found" };
        }
        const same = (held: PrototypeSession | undefined) =>
          held?.sessionId === session.sessionId &&
          held.prototypeId === session.prototypeId;
        if (prototypeSessions.has(id) && !same(prototypeSessions.get(id))) {
          throw new Error("session id taken");
        }
        for (const [other, held] of prototypeSessions) {
          if (same(held)) prototypeSessions.delete(other);
        }
        prototypeSessions.set(id, session);
        return { ok: true, value: undefined };
      },
      find: async (id) => prototypeSessions.get(id),
    },
    passes: {
      async insert(id, pass) {
        if (!sessions.has(pass.sessionId)) {
          return { ok: false, error: "session-not-found" };
        }
        if (passes.has(id)) throw new Error("pass id taken");
        passes.set(id, pass);
        return { ok: true, value: undefined };
      },
      async take(id) {
        const pass = passes.get(id);
        passes.delete(id);
        return pass;
      },
      async deleteIssuedBy(at) {
        for (const [id, pass] of passes) {
          if (pass.issuedAt <= at) passes.delete(id);
        }
      },
    },
    // The authorization server stores nothing here.
    authorization: { async deleteExpired() {} },
    agentGrants: agents.repository,
    publishingTickets: agents.tickets,
    accessProposals: agents.proposals,
    agentAllowances: inMemoryAgentAllowances(now),
    publicLinks: true,
    allow: agents.allow,
    age(milliseconds) {
      clock += milliseconds;
    },
    upload(prototypeId, content, bytes = new Uint8Array(content.size)) {
      uploaded.set(keyOf(prototypeId, content), bytes);
    },
    send: async (target, bytes) => take(target, bytes),
  };
}
