import { authorizeSpaceOwner } from "./authorize-space-owner.ts";
import type { AccessRepository, DraftRepository } from "./ports/driven.ts";
import type { GrantAccess } from "./ports/driving.ts";

export function grantAccess(deps: {
  readonly drafts: Pick<DraftRepository, "findById">;
  readonly access: Pick<AccessRepository, "listByEmail" | "save">;
}): GrantAccess {
  return {
    async execute({ actor, grant }) {
      const authorized = await authorizeSpaceOwner(deps, actor, grant);
      if (!authorized.ok) return authorized;
      await deps.access.save(grant);
      return authorized;
    },
  };
}
