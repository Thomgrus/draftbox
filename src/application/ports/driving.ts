import type { AccessTarget } from "../../domain/access.ts";
import type { Email } from "../../domain/email.ts";
import type { Prototype, PrototypeId } from "../../domain/prototype.ts";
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

// The actor, the owner of space, adds a prototype to it. The prototype has
// nothing to show yet. A missing space and an actor who does not own the space
// both read as space-not-found, so a non-owner cannot probe what exists.
export interface CreatePrototype {
  execute(command: {
    readonly actor: Email;
    readonly space: SpaceSlug;
    readonly label: string;
  }): Promise<
    Result<
      Prototype,
      "space-not-found" | "invalid-prototype-label" | "prototype-id-taken"
    >
  >;
}

// The prototypes of space the actor can view, newest first and by id when
// created at the same instant: all of them for a member of the space,
// otherwise only those shared with the actor. A missing
// space and a space where the actor can view nothing both read as
// space-not-found, unless the actor is a member of a space with no prototype.
export interface ListSpacePrototypes {
  execute(query: {
    readonly actor: Email;
    readonly space: SpaceSlug;
  }): Promise<Result<readonly Prototype[], "space-not-found">>;
}

export interface CanViewPrototype {
  execute(query: {
    readonly viewer: Email;
    readonly prototypeId: PrototypeId;
  }): Promise<boolean>;
}

// The actor, the owner of space, lets email view target, or takes that back.
// A missing space, a prototype outside the space and an actor who does not own
// the space all read as space-not-found, so a non-owner cannot probe what
// exists.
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
