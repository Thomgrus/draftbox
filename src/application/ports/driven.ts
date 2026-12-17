import type { Email } from "../../domain/email.ts";
import type { Space, SpaceSlug } from "../../domain/space.ts";

export interface SpaceRepository {
  save(space: Space): Promise<void>;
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
