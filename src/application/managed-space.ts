import {
  type AccessTarget,
  canManageSpace,
  type SpaceAccess,
} from "../domain/access.ts";
import type { Email } from "../domain/email.ts";
import type { SpaceSlug } from "../domain/space.ts";
import type { SecurityJournal, SpaceAccessRepository } from "./ports/driven.ts";

export type ManagingDeps = {
  readonly access: Pick<SpaceAccessRepository, "find">;
  readonly journal: SecurityJournal;
};

// The access of a space that the actor manages, to act on target, or
// undefined when they do not or when there is no such space. Nothing changes
// the owner of a space, but the space may be deleted right after.
export async function managedSpace(
  deps: ManagingDeps,
  actor: Email,
  space: SpaceSlug,
  target: AccessTarget = { scope: "space" },
): Promise<SpaceAccess | undefined> {
  const access = await deps.access.find(space);
  if (access === undefined) return undefined;
  if (canManageSpace(access, actor)) return access;
  deps.journal.record({ kind: "access-refused", space, target });
  return undefined;
}
