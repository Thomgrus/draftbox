import type { AccessGrant } from "../domain/access.ts";
import type { Email } from "../domain/email.ts";
import type { Result } from "../domain/result.ts";
import type { DraftRepository, SpaceRepository } from "./ports/driven.ts";
import type { AccessManagementError } from "./ports/driving.ts";

// A draft-scoped grant names a draft, so its space is the draft's space.
// A missing draft reads as a missing space: the caller learns nothing more.
export async function authorizeSpaceOwner(
  deps: {
    readonly spaces: Pick<SpaceRepository, "findBySlug">;
    readonly drafts: Pick<DraftRepository, "findById">;
  },
  actor: Email,
  grant: AccessGrant,
): Promise<Result<void, AccessManagementError>> {
  const slug =
    grant.scope === "space"
      ? grant.space
      : (await deps.drafts.findById(grant.draft))?.spaceId;
  const space =
    slug === undefined ? undefined : await deps.spaces.findBySlug(slug);
  if (space === undefined) return { ok: false, error: "space-not-found" };
  if (space.owner !== actor) return { ok: false, error: "not-space-owner" };
  return { ok: true, value: undefined };
}
