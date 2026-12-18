import type {
  AccessRepository,
  DraftRepository,
  SpaceRepository,
} from "../../src/application/ports/driven.ts";
import type { AccessGrant } from "../../src/domain/access.ts";
import type { Draft } from "../../src/domain/draft.ts";
import type { Space } from "../../src/domain/space.ts";

// One store behind every repository, so use cases see each other's writes.
export function inMemoryStore(
  seed: {
    readonly spaces?: readonly Space[];
    readonly drafts?: readonly Draft[];
    readonly grants?: readonly AccessGrant[];
  } = {},
): {
  readonly spaces: SpaceRepository;
  readonly drafts: DraftRepository;
  readonly access: AccessRepository;
} {
  const spaces = [...(seed.spaces ?? [])];
  const drafts = seed.drafts ?? [];
  let grants = [...(seed.grants ?? [])];
  return {
    spaces: {
      async insert(space, owner) {
        if (spaces.some((s) => s.slug === space.slug)) {
          return { ok: false, error: "slug-taken" };
        }
        spaces.push(space);
        grants.push({
          email: owner,
          scope: "space",
          space: space.slug,
          role: "owner",
        });
        return { ok: true, value: undefined };
      },
      findBySlug: async (slug) => spaces.find((s) => s.slug === slug),
      findBySlugs: async (slugs) =>
        spaces.filter((s) => slugs.includes(s.slug)),
    },
    drafts: {
      findById: async (id) => drafts.find((d) => d.id === id),
    },
    access: {
      async save(grant) {
        if (!grants.some((g) => sameGrant(g, grant))) grants.push(grant);
      },
      async delete(grant) {
        grants = grants.filter((g) => !sameGrant(g, grant));
      },
      listByEmail: async (email) => grants.filter((g) => g.email === email),
    },
  };
}

function sameGrant(a: AccessGrant, b: AccessGrant): boolean {
  if (a.email !== b.email || a.role !== b.role) return false;
  return a.scope === "space"
    ? b.scope === "space" && a.space === b.space
    : b.scope === "draft" && a.draft === b.draft;
}
