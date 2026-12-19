import { canViewPrototype } from "../domain/access.ts";
import { serve } from "../domain/serving.ts";
import type {
  PrototypeRepository,
  PrototypeVersionRepository,
  SpaceAccessRepository,
} from "./ports/driven.ts";
import type { ServePrototypeFile } from "./ports/driving.ts";

export function servePrototypeFile(deps: {
  readonly prototypes: Pick<PrototypeRepository, "findById">;
  readonly access: Pick<SpaceAccessRepository, "find">;
  readonly versions: Pick<PrototypeVersionRepository, "latest">;
}): ServePrototypeFile {
  return {
    async execute({ viewer, prototypeId, path }) {
      const prototype = await deps.prototypes.findById(prototypeId);
      if (prototype === undefined) return { ok: false, error: "not-found" };
      const access = await deps.access.find(prototype.spaceId);
      if (
        access === undefined ||
        !canViewPrototype(access, prototype.id, viewer)
      ) {
        return { ok: false, error: "not-found" };
      }
      const latest = await deps.versions.latest(prototype.id);
      if (latest === undefined) return { ok: false, error: "not-found" };
      const served = serve(latest.files, path);
      return served === undefined
        ? { ok: false, error: "not-found" }
        : { ok: true, value: served };
    },
  };
}
