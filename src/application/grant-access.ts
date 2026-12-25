import { grant } from "../domain/access.ts";
import type {
  PrototypeRepository,
  SpaceAccessRepository,
} from "./ports/driven.ts";
import type { GrantAccess } from "./ports/driving.ts";

export function grantAccess(deps: {
  readonly prototypes: Pick<PrototypeRepository, "findById">;
  readonly access: Pick<SpaceAccessRepository, "update">;
}): GrantAccess {
  return {
    async execute({ actor, space, email, target }) {
      if (target.scope === "prototype") {
        const prototype = await deps.prototypes.findById(target.prototypeId);
        if (prototype?.spaceId !== space) {
          return { ok: false, error: "space-not-found" };
        }
      }
      const updated = await deps.access.update(space, (current) =>
        grant(current, actor, email, target),
      );
      if (updated.ok) return updated;
      // A prototype deleted since it was looked for reads as the rest does.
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
