import type {
  AccessGrant,
  OwnerGrant,
  ViewerGrant,
} from "../../domain/access.ts";
import type { Draft, DraftId } from "../../domain/draft.ts";
import type { Email } from "../../domain/email.ts";
import type { Result } from "../../domain/result.ts";
import type { Space, SpaceSlug } from "../../domain/space.ts";

export interface SpaceRepository {
  // Stores the space and its owner grant atomically; on a taken slug, stores
  // neither.
  insert(
    space: Space,
    ownerGrant: OwnerGrant,
  ): Promise<Result<void, "slug-taken">>;
  findBySlug(slug: SpaceSlug): Promise<Space | undefined>;
  // Slugs with no stored space are skipped.
  findBySlugs(slugs: readonly SpaceSlug[]): Promise<readonly Space[]>;
}

export interface DraftRepository {
  findById(id: DraftId): Promise<Draft | undefined>;
}

// A grant's identity is (email, scope, target, role). save adds a grant once,
// and delete removes only that grant, so deleting a viewer grant leaves an
// owner grant on the same space and email in place. Saving a stored grant or
// deleting a missing one changes nothing and does not fail.
export interface AccessRepository {
  save(grant: ViewerGrant): Promise<void>;
  delete(grant: ViewerGrant): Promise<void>;
  listByEmail(email: Email): Promise<readonly AccessGrant[]>;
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
