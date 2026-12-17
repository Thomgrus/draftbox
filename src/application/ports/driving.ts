import type { AccessGrant } from "../../domain/access.ts";
import type { Draft, DraftFilePath, DraftId } from "../../domain/draft.ts";
import type { Email } from "../../domain/email.ts";
import type { Result } from "../../domain/result.ts";
import type { Space, SpaceSlug } from "../../domain/space.ts";

export type SpaceManagementError = "space-not-found" | "not-space-owner";

export interface CreateSpace {
  execute(command: {
    readonly actor: Email;
    readonly name: string;
  }): Promise<Result<Space, "creator-not-allowed">>;
}

export interface ListMySpaces {
  execute(query: { readonly actor: Email }): Promise<readonly Space[]>;
}

export type DraftFileUpload = {
  readonly path: DraftFilePath;
  readonly contentType: string;
  readonly content: Uint8Array;
};

export interface UploadDraft {
  execute(command: {
    readonly actor: Email;
    readonly space: SpaceSlug;
    readonly label: string;
    readonly source: string;
    readonly files: readonly DraftFileUpload[];
  }): Promise<Result<Draft, SpaceManagementError>>;
}

export interface GrantAccess {
  execute(command: {
    readonly actor: Email;
    readonly grant: AccessGrant;
  }): Promise<Result<void, SpaceManagementError | "draft-not-found">>;
}

export interface RevokeAccess {
  execute(command: {
    readonly actor: Email;
    readonly grant: AccessGrant;
  }): Promise<Result<void, SpaceManagementError | "draft-not-found">>;
}

export interface CanViewDraft {
  execute(query: {
    readonly viewer: Email;
    readonly draft: DraftId;
  }): Promise<boolean>;
}
