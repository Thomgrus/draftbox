import type { Brand } from "./brand.ts";
import type { DraftId } from "./draft.ts";
import type { Email } from "./email.ts";
import type { Result } from "./result.ts";

export type Role = "owner" | "viewer";

// What a grant or a revocation is about, within one space.
export type AccessTarget =
  | { readonly scope: "space" }
  | { readonly scope: "draft"; readonly draft: DraftId };

type AccessLists = {
  // One role per email: holding owner and viewer on the same space is not a
  // state.
  readonly members: ReadonlyMap<Email, Role>;
  // Sharing a single draft only ever lets someone view it.
  readonly draftViewers: ReadonlyMap<DraftId, ReadonlySet<Email>>;
};

// Who can do what on one space. Holds at least one owner: only the functions
// below build one, and none of them removes an owner.
export type SpaceAccess = Brand<AccessLists, "SpaceAccess">;

export function foundSpaceAccess(owner: Email): SpaceAccess {
  const lists: AccessLists = {
    members: new Map([[owner, "owner"]]),
    draftViewers: new Map(),
  };
  return lists as SpaceAccess;
}

export function roleOf(access: SpaceAccess, email: Email): Role | undefined {
  return access.members.get(email);
}

export function canViewDraft(
  access: SpaceAccess,
  draft: DraftId,
  viewer: Email,
): boolean {
  // Owners and viewers of the space both see its drafts.
  return (
    roleOf(access, viewer) !== undefined ||
    access.draftViewers.get(draft)?.has(viewer) === true
  );
}

// Lets email view the target. Granting the space to a member changes nothing,
// so it never demotes an owner. Draft shares are kept apart from space roles.
export function grant(
  access: SpaceAccess,
  actor: Email,
  email: Email,
  target: AccessTarget,
): Result<SpaceAccess, "not-owner"> {
  if (roleOf(access, actor) !== "owner")
    return { ok: false, error: "not-owner" };
  if (target.scope === "space") {
    if (roleOf(access, email) !== undefined) return { ok: true, value: access };
    const members = new Map(access.members).set(email, "viewer");
    return { ok: true, value: { ...access, members } };
  }
  const viewers = new Set(access.draftViewers.get(target.draft)).add(email);
  const draftViewers = new Map(access.draftViewers).set(target.draft, viewers);
  return { ok: true, value: { ...access, draftViewers } };
}

// Takes back what grant gave: a viewer's role on the space, or a share of one
// draft. An owner keeps their role, and revoking a space role leaves draft
// shares in place.
export function revoke(
  access: SpaceAccess,
  actor: Email,
  email: Email,
  target: AccessTarget,
): Result<SpaceAccess, "not-owner"> {
  if (roleOf(access, actor) !== "owner")
    return { ok: false, error: "not-owner" };
  if (target.scope === "space") {
    if (roleOf(access, email) !== "viewer") return { ok: true, value: access };
    const members = new Map(access.members);
    members.delete(email);
    return { ok: true, value: { ...access, members } };
  }
  const viewers = new Set(access.draftViewers.get(target.draft));
  viewers.delete(email);
  const draftViewers = new Map(access.draftViewers).set(target.draft, viewers);
  return { ok: true, value: { ...access, draftViewers } };
}
