import type { AccessGrant } from "../../domain/access.ts";
import type { DraftId } from "../../domain/draft.ts";
import type { Email } from "../../domain/email.ts";
import type { Result } from "../../domain/result.ts";
import type { Space } from "../../domain/space.ts";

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

export type AccessManagementError = "space-not-found" | "not-space-owner";

export interface GrantAccess {
  execute(command: {
    readonly actor: Email;
    readonly grant: AccessGrant;
  }): Promise<Result<void, AccessManagementError>>;
}

export interface RevokeAccess {
  execute(command: {
    readonly actor: Email;
    readonly grant: AccessGrant;
  }): Promise<Result<void, AccessManagementError>>;
}
