import { acting } from "../domain/agent.ts";
import { newestFirst } from "../domain/space.ts";
import type { SpaceAccessRepository, SpaceRepository } from "./ports/driven.ts";
import type { ListMySpaces } from "./ports/driving.ts";

export function listMySpaces(deps: {
  readonly spaces: Pick<SpaceRepository, "findBySlugs">;
  readonly access: Pick<SpaceAccessRepository, "rolesOf">;
}): ListMySpaces {
  return {
    async execute({ actor }) {
      const roles = await deps.access.rolesOf(acting(actor).person);
      const owned = [...roles]
        .filter(([, role]) => role === "owner")
        .map(([slug]) => slug);
      return newestFirst(await deps.spaces.findBySlugs(owned));
    },
  };
}
