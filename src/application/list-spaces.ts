import type { Space } from "../domain/space.ts";
import type { SpaceAccessRepository } from "./ports/driven.ts";
import type {
  ListMySpaces,
  ListSpaces,
  ListSpacesSharedWithMe,
} from "./ports/driving.ts";

export function listSpaces(deps: {
  readonly listMySpaces: ListMySpaces;
  readonly listSpacesSharedWithMe: ListSpacesSharedWithMe;
  readonly access: Pick<SpaceAccessRepository, "viewableBy">;
}): ListSpaces {
  return {
    async execute({ actor }) {
      const [owned, shared, viewable] = await Promise.all([
        deps.listMySpaces.execute({ actor }),
        deps.listSpacesSharedWithMe.execute({ actor }),
        deps.access.viewableBy(actor),
      ]);
      const listed = (space: Space) => ({
        space,
        holds: viewable.get(space.slug),
      });
      return { owned: owned.map(listed), shared: shared.map(listed) };
    },
  };
}
