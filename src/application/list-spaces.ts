import { LIMITS } from "../domain/limits.ts";
import type { Space } from "../domain/space.ts";
import { lastPublishedFirst } from "../domain/version.ts";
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
        deps.access.viewableBy(actor, LIMITS.picturesPerSpace),
      ]);
      const listed = (spaces: readonly Space[]) =>
        lastPublishedFirst(
          spaces.map((space) => ({ space, holds: viewable.get(space.slug) })),
          ({ holds }) => holds?.published?.last,
        );
      return { owned: listed(owned), shared: listed(shared) };
    },
  };
}
