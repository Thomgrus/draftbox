import { authorizeSpaceOwner } from "./authorize-space-owner.ts";
import type {
  AccessRepository,
  DraftRepository,
  SpaceRepository,
} from "./ports/driven.ts";
import type { RevokeAccess } from "./ports/driving.ts";

export function revokeAccess(deps: {
  readonly spaces: Pick<SpaceRepository, "findBySlug">;
  readonly drafts: Pick<DraftRepository, "findById">;
  readonly access: Pick<AccessRepository, "delete">;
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
