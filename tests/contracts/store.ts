import type {
  PassRepository,
  PreviewRepository,
  PrototypeRepository,
  PrototypeSessionRepository,
  PrototypeVersionRepository,
  SessionRepository,
  SpaceAccessRepository,
  SpaceRepository,
} from "../../src/application/ports/driven.ts";
import { parseEmail } from "../../src/domain/email.ts";
import {
  type NewPrototype,
  type PrototypeId,
  parsePrototypeId,
  parsePrototypeLabel,
} from "../../src/domain/prototype.ts";
import {
  parsePrototypeSessionId,
  parseSessionId,
} from "../../src/domain/session.ts";
import {
  type NewSpace,
  parseSpaceName,
  parseSpaceSlug,
} from "../../src/domain/space.ts";
import {
  type PrototypeVersion,
  parseContentHash,
  parseManifest,
} from "../../src/domain/version.ts";
import { unwrap } from "../unwrap.ts";

// The repositories of one storage, which see each other's writes.
export type Store = {
  readonly spaces: SpaceRepository;
  readonly access: SpaceAccessRepository;
  readonly prototypes: PrototypeRepository;
  readonly versions: PrototypeVersionRepository;
  readonly previews: PreviewRepository;
  readonly sessions: SessionRepository;
  readonly prototypeSessions: PrototypeSessionRepository;
  readonly passes: PassRepository;
  // Makes that many milliseconds go by, on the clock of the storage, for
  // what sweeps say they are removing.
  readonly age: (milliseconds: number) => void | Promise<void>;
};

// Hands over a storage that holds nothing.
export type OpenStore = () => Promise<Store>;

export const owner = unwrap(parseEmail("owner@example.com"));
export const viewer = unwrap(parseEmail("viewer@example.com"));
export const guest = unwrap(parseEmail("guest@example.com"));

export function space(slug: string, name = "Landing pages"): NewSpace {
  return {
    slug: unwrap(parseSpaceSlug(slug)),
    name: unwrap(parseSpaceName(name)),
    createdAt: new Date("2026-01-01T10:00:00.123Z"),
  };
}

export function prototypeOf(
  id: string,
  spaceOf: NewSpace,
  label = "Hero v2",
): NewPrototype {
  return {
    id: unwrap(parsePrototypeId(id)),
    spaceId: spaceOf.slug,
    label: unwrap(parsePrototypeLabel(label)),
    createdAt: new Date("2026-01-02T10:00:00.456Z"),
    openTo: { kind: "invited" },
  };
}

export const landing = space("k3x9q2m7a1b4");
export const clients = space("a1b2c3d4e5f6", "Clients");
export const hero = prototypeOf("p1aaaaaaaaaa", landing);
export const pricing = prototypeOf("p2aaaaaaaaaa", landing, "Pricing");
export const portal = prototypeOf("p3aaaaaaaaaa", clients, "Portal");

// The answer of a limit that nothing reaches.
export const always = () => true;

// A number of versions to keep that nothing reaches.
const ALL = 1000;

// Stores the version next answers with, as a publication does that has
// just found its contents in the storage.
export async function publishIn(
  store: Pick<Store, "versions">,
  prototypeId: PrototypeId,
  next: (latest: PrototypeVersion | undefined) => PrototypeVersion,
  keep = ALL,
) {
  const seen = await store.versions.removal(prototypeId);
  return store.versions.publish(prototypeId, next, seen ?? 0n, keep);
}

export const deletedAt = new Date("2026-04-01T12:00:00.321Z");
const hash = unwrap(parseContentHash("a".repeat(64)));
export const files = unwrap(
  parseManifest([{ path: "index.html", hash, size: 120 }]),
);
export const visit = unwrap(parseSessionId("a".repeat(64)));
export const atHero = unwrap(parsePrototypeSessionId("b".repeat(64)));
export const atPricing = unwrap(parsePrototypeSessionId("c".repeat(64)));

// A storage where two prototypes of a space each have a version, a content
// claimed, someone they are shared with and a prototype session at their
// address.
export async function inUse(open: OpenStore) {
  const store = await open();
  await store.spaces.insert(landing, owner, always);
  await store.sessions.insert(visit, {
    email: viewer,
    openedAt: deletedAt,
    lastSeenAt: deletedAt,
  });
  for (const [prototype, session] of [
    [hero, atHero],
    [pricing, atPricing],
  ] as const) {
    await store.prototypes.insert(prototype, always);
    await publishIn(store, prototype.id, () => ({
      prototypeId: prototype.id,
      number: 1,
      files,
      createdAt: deletedAt,
      client: undefined,
    }));
    await store.versions.claim(prototype.id, [hash], deletedAt);
    await store.prototypeSessions.insert(session, {
      sessionId: visit,
      prototypeId: prototype.id,
    });
  }
  await store.access.update(landing.slug, () => ({
    ok: true,
    value: {
      owner,
      viewers: new Set([viewer]),
      prototypeViewers: new Map([
        [hero.id, new Set([guest])],
        [pricing.id, new Set([guest])],
      ]),
    },
  }));
  return store;
}
