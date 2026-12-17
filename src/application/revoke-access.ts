import { authorizeSpaceOwner } from "./authorize-space-owner.ts";
import type { AccessRepository, DraftRepository } from "./ports/driven.ts";
import type { RevokeAccess } from "./ports/driving.ts";

export function revokeAccess(deps: {
  readonly drafts: Pick<DraftRepository, "findById">;
  readonly access: Pick<AccessRepository, "listByEmail" | "delete">;
}): RevokeAccess {
  return {
    async execute({ actor, grant }) {
      const authorized = await authorizeSpaceOwner(deps, actor, grant);
      if (!authorized.ok) return authorized;
      await deps.access.delete(grant);
      return authorized;
    },
  };
}
