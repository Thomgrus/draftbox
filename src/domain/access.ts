import type { Draft, DraftId } from "./draft.ts";
import type { Email } from "./email.ts";
import type { SpaceSlug } from "./space.ts";

type SpaceGrant<Role extends "owner" | "viewer"> = {
  readonly email: Email;
  readonly scope: "space";
  readonly space: SpaceSlug;
  readonly role: Role;
};

// Ownership is held on a whole space only: owning a single draft is not a state.
type DraftGrant = {
  readonly email: Email;
  readonly scope: "draft";
  readonly draft: DraftId;
  readonly role: "viewer";
};

// The only grants anyone can give or take away, so no one can revoke an owner.
export type ViewerGrant = SpaceGrant<"viewer"> | DraftGrant;

export type OwnerGrant = SpaceGrant<"owner">;

export type AccessGrant = OwnerGrant | ViewerGrant;

export function ownedSpaces(
  owner: Email,
  grants: readonly AccessGrant[],
): readonly SpaceSlug[] {
  return grants
    .filter((grant) => grant.role === "owner")
    .filter((grant) => grant.email === owner)
    .map((grant) => grant.space);
}

export function isSpaceOwner(
  space: SpaceSlug,
  actor: Email,
  grants: readonly AccessGrant[],
): boolean {
  return ownedSpaces(actor, grants).includes(space);
}

export function canViewDraft(
  draft: Draft,
  viewer: Email,
  grants: readonly AccessGrant[],
): boolean {
  // Owners and viewers of the space both see its drafts.
  return grants.some(
    (grant) =>
      grant.email === viewer &&
      (grant.scope === "space"
        ? grant.space === draft.spaceId
        : grant.draft === draft.id),
  );
}
