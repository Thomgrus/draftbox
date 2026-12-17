import type { DraftId } from "../../domain/draft.ts";
import type { Email } from "../../domain/email.ts";
import type { Space, SpaceSlug } from "../../domain/space.ts";

export interface SpaceRepository {
  save(space: Space): Promise<void>;
  findBySlug(slug: SpaceSlug): Promise<Space | undefined>;
  listByOwner(owner: Email): Promise<readonly Space[]>;
}

export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  spaceSlug(): SpaceSlug;
  draftId(): DraftId;
}

export interface CreatorAllowlist {
  includes(email: Email): boolean;
}
