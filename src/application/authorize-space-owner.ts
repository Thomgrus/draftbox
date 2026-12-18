import { isSpaceOwner, type ViewerGrant } from "../domain/access.ts";
import type { Email } from "../domain/email.ts";
import type { Result } from "../domain/result.ts";
import type { AccessRepository, DraftRepository } from "./ports/driven.ts";

// Checks that the actor owns the space a viewer grant targets, before
// granting or revoking it.
export interface SpaceOwnerAuthorizer {
  authorize(
    actor: Email,
    grant: ViewerGrant,
  ): Promise<Result<void, "space-not-found">>;
}

export function spaceOwnerAuthorizer(deps: {
  readonly drafts: Pick<DraftRepository, "findById">;
  readonly access: Pick<AccessRepository, "listByEmail">;
}): SpaceOwnerAuthorizer {
  async function ownsGrantSpace(
    actor: Email,
    grant: ViewerGrant,
  ): Promise<boolean> {
    const grants = await deps.access.listByEmail(actor);
    if (grant.scope === "space") {
      return isSpaceOwner(grant.space, actor, grants);
    }
    // A draft-scoped grant names a draft, so its space is the draft's space.
    const draft = await deps.drafts.findById(grant.draft);
    return draft !== undefined && isSpaceOwner(draft.spaceId, actor, grants);
  }

  return {
    // Every space has an owner grant, so a space the actor does not own and a
    // missing space read the same: a non-owner cannot probe which spaces or
    // drafts exist.
    async authorize(actor, grant) {
      return (await ownsGrantSpace(actor, grant))
        ? { ok: true, value: undefined }
        : { ok: false, error: "space-not-found" };
    },
  };
}
