import type { SpaceOwnerAuthorizer } from "./authorize-space-owner.ts";
import type { AccessRepository } from "./ports/driven.ts";
import type { RevokeAccess } from "./ports/driving.ts";

export function revokeAccess(deps: {
  readonly authorizer: SpaceOwnerAuthorizer;
  readonly access: Pick<AccessRepository, "delete">;
}): RevokeAccess {
  return {
    async execute({ actor, grant }) {
      const authorized = await deps.authorizer.authorize(actor, grant);
      if (!authorized.ok) return authorized;
      await deps.access.delete(grant);
      return authorized;
    },
  };
}
