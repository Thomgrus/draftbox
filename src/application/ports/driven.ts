import type { AccessGrant } from "../../domain/access.ts";
import type { Draft, DraftFile, DraftId } from "../../domain/draft.ts";
import type { Email } from "../../domain/email.ts";
import type { Space, SpaceSlug } from "../../domain/space.ts";

export interface SpaceRepository {
  save(space: Space): Promise<void>;
  findBySlug(slug: SpaceSlug): Promise<Space | undefined>;
  listByOwner(owner: Email): Promise<readonly Space[]>;
}

export interface DraftRepository {
  save(draft: Draft): Promise<void>;
  findById(id: DraftId): Promise<Draft | undefined>;
}

export interface AccessRepository {
  save(grant: AccessGrant): Promise<void>;
  delete(grant: AccessGrant): Promise<void>;
  listByEmail(email: Email): Promise<readonly AccessGrant[]>;
}

export interface DraftFileStore {
  put(draft: DraftId, file: DraftFile, content: Uint8Array): Promise<void>;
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
