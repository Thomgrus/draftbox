import { type ManagingDeps, managedSpace } from "./managed-space.ts";
import type { Clock, SpaceRepository } from "./ports/driven.ts";
import type { DeleteSpace } from "./ports/driving.ts";

const NOT_FOUND = { ok: false, error: "space-not-found" } as const;

export function deleteSpace(
  deps: ManagingDeps & {
    readonly spaces: Pick<SpaceRepository, "delete">;
    readonly clock: Clock;
  },
): DeleteSpace {
  return {
    async execute({ actor, space }) {
      const access = await managedSpace(deps, actor, space);
      if (access === undefined) return NOT_FOUND;
      const deleted = await deps.spaces.delete(space, () => deps.clock.now());
      return deleted ? { ok: true, value: undefined } : NOT_FOUND;
    },
  };
}
