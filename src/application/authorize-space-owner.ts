import type { AccessGrant } from "../domain/access.ts";
import type { Email } from "../domain/email.ts";
import type { Result } from "../domain/result.ts";
import type { Space } from "../domain/space.ts";
import type { DraftRepository, SpaceRepository } from "./ports/driven.ts";
import type { AccessManagementError } from "./ports/driving.ts";

type Deps = {
  readonly spaces: Pick<SpaceRepository, "findBySlug">;
  readonly drafts: Pick<DraftRepository, "findById">;
};

export async function authorizeSpaceOwner(
  deps: Deps,
  actor: Email,
  grant: AccessGrant,
): Promise<Result<void, AccessManagementError>> {
  const space = await findGrantSpace(deps, grant);
  if (space === undefined) return { ok: false, error: "space-not-found" };
  if (space.owner !== actor) return { ok: false, error: "not-space-owner" };
  return { ok: true, value: undefined };
}

// A draft-scoped grant names a draft, so its space is the draft's space.
// A missing draft reads as a missing space: the caller learns nothing more.
async function findGrantSpace(
  deps: Deps,
  grant: AccessGrant,
): Promise<Space | undefined> {
  if (grant.scope === "space") return deps.spaces.findBySlug(grant.space);
  const draft = await deps.drafts.findById(grant.draft);
  if (draft === undefined) return undefined;
  return deps.spaces.findBySlug(draft.spaceId);
}
