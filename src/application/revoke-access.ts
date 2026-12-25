import { revoke } from "../domain/access.ts";
import type { SpaceAccessRepository } from "./ports/driven.ts";
import type { RevokeAccess } from "./ports/driving.ts";

export function revokeAccess(deps: {
  readonly access: Pick<SpaceAccessRepository, "update">;
}): RevokeAccess {
  return {
    async execute({ actor, space, email, target }) {
      const updated = await deps.access.update(space, (current) =>
        revoke(current, actor, email, target),
      );
      return updated.ok ? updated : { ok: false, error: "space-not-found" };
    },
  };
}
