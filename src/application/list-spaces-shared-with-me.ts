import { personBehind } from "../domain/agent.ts";
import { newestFirst } from "../domain/space.ts";
import type { SpaceAccessRepository, SpaceRepository } from "./ports/driven.ts";
import type { ListSpacesSharedWithMe } from "./ports/driving.ts";

export function listSpacesSharedWithMe(deps: {
  readonly spaces: Pick<SpaceRepository, "findBySlugs">;
  readonly access: Pick<SpaceAccessRepository, "sharedWith">;
}): ListSpacesSharedWithMe {
  return {
    async execute({ actor }) {
      const shared = await deps.access.sharedWith(personBehind(actor));
      return newestFirst(await deps.spaces.findBySlugs([...shared]));
    },
  };
}
