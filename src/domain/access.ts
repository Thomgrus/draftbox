import type { Email } from "./email.ts";
import { LIMITS } from "./limits.ts";
import type { PrototypeId } from "./prototype.ts";
import type { Result } from "./result.ts";

export type Role = "owner" | "viewer";

// What a grant or a revocation is about, within one space.
export type AccessTarget =
  | { readonly scope: "space" }
  | { readonly scope: "prototype"; readonly prototypeId: PrototypeId };

// Who can do what on one space. A space always has its one owner, because
// this type cannot be written without one. An owner who also appears in
// viewers is still the owner, but grant never puts them there: viewers is
// stored and shown as it is, so it lists only people who are viewers.
export type SpaceAccess = {
  readonly owner: Email;
  readonly viewers: ReadonlySet<Email>;
  // Sharing a single prototype only ever lets someone view it.
  readonly prototypeViewers: ReadonlyMap<PrototypeId, ReadonlySet<Email>>;
};

// Who was let in, apart from the owner.
export type SpaceGrants = Pick<SpaceAccess, "viewers" | "prototypeViewers">;

export function foundSpaceAccess(owner: Email): SpaceAccess {
  return { owner, viewers: new Set(), prototypeViewers: new Map() };
}

export function roleOf(access: SpaceAccess, email: Email): Role | undefined {
  if (email === access.owner) return "owner";
  return access.viewers.has(email) ? "viewer" : undefined;
}

// The owner and the viewers are the members of a space. Someone who was only
// shared single prototypes is not one.
export function isMember(access: SpaceAccess, email: Email): boolean {
  return roleOf(access, email) !== undefined;
}

// Managing a space is sharing it and adding prototypes to it. Only its owner
// does.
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

const domainOf = (email: Email) => email.slice(email.lastIndexOf("@") + 1);

// Whether nobody who was let in the space, nor its owner, has an address at
// the domain of this one: that of a stranger, or a colleague's mistyped.
export function isFirstAtItsDomain(access: SpaceAccess, email: Email): boolean {
  const known = [
    access.owner,
    ...access.viewers,
    ...[...access.prototypeViewers.values()].flatMap((each) => [...each]),
  ];
  return !known.some((other) => domainOf(other) === domainOf(email));
}

// Each viewer of the space is one grant, and so is each share of a prototype:
// someone who was shared two prototypes holds two.
function grantCount(access: SpaceAccess): number {
  return access.prototypeViewers
    .values()
    .reduce((count, viewers) => count + viewers.size, access.viewers.size);
}

// Whether email was given the target, by a grant of its own: a viewer of the
// space holds none on its prototypes for that.
function holds(
  access: SpaceAccess,
  email: Email,
  target: AccessTarget,
): boolean {
  const viewers =
    target.scope === "space"
      ? access.viewers
      : access.prototypeViewers.get(target.prototypeId);
  return viewers?.has(email) === true;
}

function withGrant(
  access: SpaceAccess,
  email: Email,
  target: AccessTarget,
): SpaceAccess {
  if (target.scope === "space") {
    return { ...access, viewers: new Set(access.viewers).add(email) };
  }
  const viewers = new Set(access.prototypeViewers.get(target.prototypeId)).add(
    email,
  );
  const prototypeViewers = new Map(access.prototypeViewers).set(
    target.prototypeId,
    viewers,
  );
  return { ...access, prototypeViewers };
}

// Lets email view the target. Granting to the owner changes nothing, as they
// view it all already, and neither does granting what email already has: the
// access is then the very one that was given.
// Prototype shares are kept apart from space roles.
export function grant(
  access: SpaceAccess,
  actor: Email,
  email: Email,
  target: AccessTarget,
): Result<SpaceAccess, "not-owner" | "too-many-grants"> {
  if (!canManageSpace(access, actor)) return { ok: false, error: "not-owner" };
  if (email === access.owner || holds(access, email, target)) {
    return { ok: true, value: access };
  }
  const granted = withGrant(access, email, target);
  return grantCount(granted) > LIMITS.grantsPerSpace
    ? { ok: false, error: "too-many-grants" }
    : { ok: true, value: granted };
}

// Takes back what grant gave: a viewer's role on the space, or a share of one
// prototype. The owner keeps their role, and revoking a space role leaves
// prototype shares in place. The access is the very one that was given when
// email had nothing to take back.
export function revoke(
  access: SpaceAccess,
  actor: Email,
  email: Email,
  target: AccessTarget,
): Result<SpaceAccess, "not-owner"> {
  if (!canManageSpace(access, actor)) return { ok: false, error: "not-owner" };
  if (!holds(access, email, target)) return { ok: true, value: access };
  if (target.scope === "space") {
    const viewers = new Set(access.viewers);
    viewers.delete(email);
    return { ok: true, value: { ...access, viewers } };
  }
  const viewers = new Set(access.prototypeViewers.get(target.prototypeId));
  viewers.delete(email);
  const prototypeViewers = new Map(access.prototypeViewers).set(
    target.prototypeId,
    viewers,
  );
  return { ok: true, value: { ...access, prototypeViewers } };
}
