import { ownedSpaces } from "../domain/access.ts";
import type { AccessRepository, SpaceRepository } from "./ports/driven.ts";
import type { ListMySpaces } from "./ports/driving.ts";

export function listMySpaces(deps: {
  readonly spaces: Pick<SpaceRepository, "findBySlugs">;
  readonly access: Pick<AccessRepository, "listByEmail">;
}): ListMySpaces {
  return {
    async execute({ actor }) {
      const grants = await deps.access.listByEmail(actor);
      return deps.spaces.findBySlugs(ownedSpaces(actor, grants));
    },
  };
}
