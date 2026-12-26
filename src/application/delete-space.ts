import { canManageSpace } from "../domain/access.ts";
import type {
  Clock,
  SpaceAccessRepository,
  SpaceRepository,
} from "./ports/driven.ts";
import type { DeleteSpace } from "./ports/driving.ts";

const NOT_FOUND = { ok: false, error: "space-not-found" } as const;

export function deleteSpace(deps: {
  readonly access: Pick<SpaceAccessRepository, "find">;
  readonly spaces: Pick<SpaceRepository, "delete">;
  readonly clock: Clock;
}): DeleteSpace {
  return {
    async execute({ actor, space }) {
      // Nothing changes the owner of a space, but the space may be deleted
      // right after.
      const access = await deps.access.find(space);
      if (access === undefined || !canManageSpace(access, actor)) {
        return NOT_FOUND;
      }
      const deleted = await deps.spaces.delete(space, () => deps.clock.now());
      return deleted ? { ok: true, value: undefined } : NOT_FOUND;
    },
  };
}
