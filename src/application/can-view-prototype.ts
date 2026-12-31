import type { CanViewPrototype } from "./ports/driving.ts";
import { type ViewingDeps, viewablePrototype } from "./viewable-prototype.ts";

export function canViewPrototype(deps: ViewingDeps): CanViewPrototype {
  return {
    async execute({ viewer, prototypeId }) {
      const viewable = await viewablePrototype(deps, viewer, prototypeId);
      return viewable !== undefined;
    },
  };
}
