import type { Email } from "../../domain/email.ts";
import type { Result } from "../../domain/result.ts";
import type { Space, SpaceSlug } from "../../domain/space.ts";

export interface SpaceRepository {
  insert(space: Space): Promise<Result<void, "slug-taken">>;
  listByOwner(owner: Email): Promise<readonly Space[]>;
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
