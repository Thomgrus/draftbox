import type {
  PrototypeRepository,
  SpaceAccessRepository,
  SpaceRepository,
} from "../../src/application/ports/driven.ts";
import {
  type Role,
  roleOf,
  type SpaceAccess,
} from "../../src/domain/access.ts";
import type { Prototype } from "../../src/domain/prototype.ts";
import type { Space, SpaceSlug } from "../../src/domain/space.ts";

type StoredSpace = { readonly space: Space; access: SpaceAccess };

// One store behind every repository, so use cases see each other's writes.
export function inMemoryStore(
  seed: {
    readonly spaces?: readonly StoredSpace[];
    readonly prototypes?: readonly Prototype[];
  } = {},
): {
  readonly spaces: SpaceRepository;
  readonly access: SpaceAccessRepository;
  readonly prototypes: PrototypeRepository;
} {
  const stored = new Map<SpaceSlug, StoredSpace>(
    (seed.spaces ?? []).map((entry) => [entry.space.slug, { ...entry }]),
  );
  const prototypes = [...(seed.prototypes ?? [])];
  return {
    spaces: {
      async insert(space, access) {
        if (stored.has(space.slug)) return { ok: false, error: "slug-taken" };
        stored.set(space.slug, { space, access });
        return { ok: true, value: undefined };
      },
      findBySlugs: async (slugs) =>
        slugs.flatMap((slug) => stored.get(slug)?.space ?? []),
    },
    access: {
      find: async (slug) => stored.get(slug)?.access,
      async update(slug, change) {
        const entry = stored.get(slug);
        if (entry === undefined) return { ok: false, error: "space-not-found" };
        const changed = change(entry.access);
        if (!changed.ok) return changed;
        entry.access = changed.value;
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
    },
    prototypes: {
      async insert(prototype) {
        if (prototypes.some((p) => p.id === prototype.id)) {
          return { ok: false, error: "prototype-id-taken" };
        }
        prototypes.push(prototype);
        return { ok: true, value: undefined };
      },
      findById: async (id) => prototypes.find((p) => p.id === id),
      findBySpace: async (space) =>
        prototypes.filter((p) => p.spaceId === space),
    },
  };
}
