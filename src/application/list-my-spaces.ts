import type { SpaceAccessRepository, SpaceRepository } from "./ports/driven.ts";
import type { ListMySpaces } from "./ports/driving.ts";

export function listMySpaces(deps: {
  readonly spaces: Pick<SpaceRepository, "findBySlugs">;
  readonly access: Pick<SpaceAccessRepository, "rolesOf">;
}): ListMySpaces {
  return {
    async execute({ actor }) {
      const roles = await deps.access.rolesOf(actor);
      const owned = [...roles]
        .filter(([, role]) => role === "owner")
        .map(([slug]) => slug);
      const spaces = await deps.spaces.findBySlugs(owned);
      return spaces.toSorted(
        (a, b) =>
          b.createdAt.getTime() - a.createdAt.getTime() ||
          a.slug.localeCompare(b.slug),
      );
    },
  };
}
