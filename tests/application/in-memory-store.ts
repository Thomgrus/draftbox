import type {
  DraftRepository,
  SpaceAccessRepository,
  SpaceRepository,
} from "../../src/application/ports/driven.ts";
import {
  type Role,
  roleOf,
  type SpaceAccess,
} from "../../src/domain/access.ts";
import type { Draft } from "../../src/domain/draft.ts";
import type { Space, SpaceSlug } from "../../src/domain/space.ts";

type StoredSpace = { readonly space: Space; access: SpaceAccess };

// One store behind every repository, so use cases see each other's writes.
export function inMemoryStore(
  seed: {
    readonly spaces?: readonly StoredSpace[];
    readonly drafts?: readonly Draft[];
  } = {},
): {
  readonly spaces: SpaceRepository;
  readonly access: SpaceAccessRepository;
  readonly drafts: DraftRepository;
} {
  const stored = new Map<SpaceSlug, StoredSpace>(
    (seed.spaces ?? []).map((entry) => [entry.space.slug, { ...entry }]),
  );
  const drafts = seed.drafts ?? [];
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
    drafts: {
      findById: async (id) => drafts.find((d) => d.id === id),
    },
  };
}
