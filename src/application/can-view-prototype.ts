import { canViewPrototype as allowsViewing } from "../domain/access.ts";
import type {
  PrototypeRepository,
  SpaceAccessRepository,
} from "./ports/driven.ts";
import type { CanViewPrototype } from "./ports/driving.ts";

export function canViewPrototype(deps: {
  readonly prototypes: Pick<PrototypeRepository, "findById">;
  readonly access: Pick<SpaceAccessRepository, "find">;
}): CanViewPrototype {
  return {
    async execute({ viewer, prototypeId }) {
      const prototype = await deps.prototypes.findById(prototypeId);
      if (prototype === undefined) return false;
      const access = await deps.access.find(prototype.spaceId);
      if (access === undefined) return false;
      return allowsViewing(access, prototype.id, viewer);
    },
  };
}
