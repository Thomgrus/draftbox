import { grant } from "../domain/access.ts";
import type { SpaceAccessRepository } from "./ports/driven.ts";
import type { GrantAccess } from "./ports/driving.ts";

export function grantAccess(deps: {
  readonly access: Pick<SpaceAccessRepository, "update">;
}): GrantAccess {
  return {
    async execute({ actor, space, email, target }) {
      const updated = await deps.access.update(space, (current) =>
        grant(current, actor, email, target),
      );
      if (updated.ok) return updated;
      // A prototype that the space does not hold reads as the rest does.
      return {
        ok: false,
        error:
          updated.error === "too-many-grants"
            ? updated.error
            : "space-not-found",
      };
    },
  };
}
