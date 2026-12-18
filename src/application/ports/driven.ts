import type { Role, SpaceAccess } from "../../domain/access.ts";
import type { Email } from "../../domain/email.ts";
import type { Prototype, PrototypeId } from "../../domain/prototype.ts";
import type { Result } from "../../domain/result.ts";
import type { Space, SpaceSlug } from "../../domain/space.ts";

export interface SpaceRepository {
  // Stores the space and its initial access atomically; on a taken slug,
  // stores neither.
  insert(
    space: Space,
    access: SpaceAccess,
  ): Promise<Result<void, "slug-taken">>;
  // Slugs with no stored space are skipped.
  findBySlugs(slugs: readonly SpaceSlug[]): Promise<readonly Space[]>;
}

export interface SpaceAccessRepository {
  // undefined when no space has this slug.
  find(space: SpaceSlug): Promise<SpaceAccess | undefined>;
  // Reads the space's access, applies change and stores what it returns, as
  // one step that no other update of the same space interleaves with. Stores
  // nothing when the space is missing or change fails. change does no IO, so
  // the step stays short.
  update<E extends string>(
    space: SpaceSlug,
    change: (current: SpaceAccess) => Result<SpaceAccess, E>,
  ): Promise<Result<void, E | "space-not-found">>;
  // The role email holds on each space it is a member of. Prototype shares are
  // not listed.
  rolesOf(email: Email): Promise<ReadonlyMap<SpaceSlug, Role>>;
}

export interface PrototypeRepository {
  findById(id: PrototypeId): Promise<Prototype | undefined>;
}

export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  spaceSlug(): SpaceSlug;
}

export interface CreatorAllowlist {
  includes(email: Email): boolean;
}
