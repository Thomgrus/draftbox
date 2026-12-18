import type { SpaceOwnerAuthorizer } from "./authorize-space-owner.ts";
import type { AccessRepository } from "./ports/driven.ts";
import type { GrantAccess } from "./ports/driving.ts";

export function grantAccess(deps: {
  readonly authorizer: SpaceOwnerAuthorizer;
  readonly access: Pick<AccessRepository, "save">;
}): GrantAccess {
  return {
    async execute({ actor, grant }) {
      const authorized = await deps.authorizer.authorize(actor, grant);
      if (!authorized.ok) return authorized;
      await deps.access.save(grant);
      return authorized;
    },
  };
}
