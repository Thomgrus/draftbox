import type {
  PreviewRepository,
  PrototypeVersionRepository,
} from "./ports/driven.ts";
import type { ShowPreview } from "./ports/driving.ts";
import { type ViewingDeps, viewablePrototype } from "./viewable-prototype.ts";

export function showPreview(
  deps: ViewingDeps & {
    readonly versions: Pick<PrototypeVersionRepository, "latestOfEach">;
    readonly previews: Pick<PreviewRepository, "find">;
  },
): ShowPreview {
  return {
    async execute({ viewer, space, prototypeId }) {
      const prototype = await viewablePrototype(deps, viewer, prototypeId);
      if (prototype?.spaceId !== space) return undefined;
      const latest = await deps.versions.latestOfEach([prototypeId]);
      const shown = latest.get(prototypeId);
      if (!shown?.pictured) return undefined;
      const { number } = shown;
      return {
        number,
        picture: () => deps.previews.find(prototypeId, number),
      };
    },
  };
}
