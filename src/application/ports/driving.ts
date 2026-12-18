import type { AccessTarget } from "../../domain/access.ts";
import type { DraftId } from "../../domain/draft.ts";
import type { Email } from "../../domain/email.ts";
import type { Result } from "../../domain/result.ts";
import type { Space, SpaceSlug } from "../../domain/space.ts";

export interface CreateSpace {
  execute(command: {
    readonly actor: Email;
    readonly name: string;
  }): Promise<
    Result<Space, "creator-not-allowed" | "invalid-space-name" | "slug-taken">
  >;
}

export interface ListMySpaces {
  execute(query: { readonly actor: Email }): Promise<readonly Space[]>;
}

export interface CanViewDraft {
  execute(query: {
    readonly viewer: Email;
    readonly draft: DraftId;
  }): Promise<boolean>;
}

// The actor, an owner of space, lets email view target, or takes that back.
// A missing space, a draft outside the space and an actor who does not own the
// space all read as space-not-found, so a non-owner cannot probe what exists.
type AccessCommand = {
  readonly actor: Email;
  readonly space: SpaceSlug;
  readonly email: Email;
  readonly target: AccessTarget;
};

export interface GrantAccess {
  execute(command: AccessCommand): Promise<Result<void, "space-not-found">>;
}

export interface RevokeAccess {
  execute(command: AccessCommand): Promise<Result<void, "space-not-found">>;
}
