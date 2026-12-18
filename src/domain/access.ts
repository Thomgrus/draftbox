import type { Brand } from "./brand.ts";
import type { Email } from "./email.ts";
import type { PrototypeId } from "./prototype.ts";
import type { Result } from "./result.ts";

export type Role = "owner" | "viewer";

// What a grant or a revocation is about, within one space.
export type AccessTarget =
  | { readonly scope: "space" }
  | { readonly scope: "prototype"; readonly prototypeId: PrototypeId };

type AccessLists = {
  // One role per email: holding owner and viewer on the same space is not a
  // state.
  readonly members: ReadonlyMap<Email, Role>;
  // Sharing a single prototype only ever lets someone view it.
  readonly prototypeViewers: ReadonlyMap<PrototypeId, ReadonlySet<Email>>;
};

// Who can do what on one space. Holds at least one owner: only the functions
// below build one, and none of them removes an owner.
export type SpaceAccess = Brand<AccessLists, "SpaceAccess">;

export function foundSpaceAccess(owner: Email): SpaceAccess {
  const lists: AccessLists = {
    members: new Map([[owner, "owner"]]),
    prototypeViewers: new Map(),
  };
  // biome-ignore lint/plugin/no-type-assertion: the lists were just built with an owner, which is all a SpaceAccess promises
  return lists as SpaceAccess;
}

export function roleOf(access: SpaceAccess, email: Email): Role | undefined {
  return access.members.get(email);
}

// Owners and viewers are the members of a space. Someone who was only shared
// single prototypes is not one.
export function isMember(access: SpaceAccess, email: Email): boolean {
  return roleOf(access, email) !== undefined;
}

// Managing a space is sharing it and adding prototypes to it. Only its owners
// do.
export function canManageSpace(access: SpaceAccess, email: Email): boolean {
  return roleOf(access, email) === "owner";
}

export function canViewPrototype(
  access: SpaceAccess,
  prototypeId: PrototypeId,
  viewer: Email,
): boolean {
  return (
    isMember(access, viewer) ||
    access.prototypeViewers.get(prototypeId)?.has(viewer) === true
  );
}

// Lets email view the target. Granting the space to a member changes nothing,
// so it never demotes an owner. Prototype shares are kept apart from space
// roles.
export function grant(
  access: SpaceAccess,
  actor: Email,
  email: Email,
  target: AccessTarget,
): Result<SpaceAccess, "not-owner"> {
  if (!canManageSpace(access, actor)) return { ok: false, error: "not-owner" };
  if (target.scope === "space") {
    if (isMember(access, email)) return { ok: true, value: access };
    const members = new Map(access.members).set(email, "viewer");
    return { ok: true, value: { ...access, members } };
  }
  const viewers = new Set(access.prototypeViewers.get(target.prototypeId)).add(
    email,
  );
  const prototypeViewers = new Map(access.prototypeViewers).set(
    target.prototypeId,
    viewers,
  );
  return { ok: true, value: { ...access, prototypeViewers } };
}

// Takes back what grant gave: a viewer's role on the space, or a share of one
// prototype. An owner keeps their role, and revoking a space role leaves
// prototype shares in place.
export function revoke(
  access: SpaceAccess,
  actor: Email,
  email: Email,
  target: AccessTarget,
): Result<SpaceAccess, "not-owner"> {
  if (!canManageSpace(access, actor)) return { ok: false, error: "not-owner" };
  if (target.scope === "space") {
    if (roleOf(access, email) !== "viewer") return { ok: true, value: access };
    const members = new Map(access.members);
    members.delete(email);
    return { ok: true, value: { ...access, members } };
  }
  const viewers = new Set(access.prototypeViewers.get(target.prototypeId));
  viewers.delete(email);
  const prototypeViewers = new Map(access.prototypeViewers).set(
    target.prototypeId,
    viewers,
  );
  return { ok: true, value: { ...access, prototypeViewers } };
}
