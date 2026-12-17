import type { SpaceRepository } from "./ports/driven.ts";
import type { ListMySpaces } from "./ports/driving.ts";

export function listMySpaces(deps: {
  readonly spaces: Pick<SpaceRepository, "listByOwner">;
}): ListMySpaces {
  return {
    execute: ({ actor }) => deps.spaces.listByOwner(actor),
  };
}
