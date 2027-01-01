import type { PrototypeVersionRepository } from "./ports/driven.ts";
import type { ExplainVisit } from "./ports/driving.ts";
import { lookedAt, type ViewingDeps } from "./viewable-prototype.ts";

export function explainVisit(
  deps: Omit<ViewingDeps, "journal"> & {
    readonly versions: Pick<PrototypeVersionRepository, "recent">;
  },
): ExplainVisit {
  return {
    async execute({ viewer, prototypeId }) {
      const found = await lookedAt(deps, viewer, prototypeId);
      if (!found?.viewable) return { ok: false, error: "prototype-not-found" };
      const versions = await deps.versions.recent(prototypeId, 1);
      const { prototype } = found;
      return {
        ok: true,
        value: { prototype, published: versions.length > 0 },
      };
    },
  };
}
