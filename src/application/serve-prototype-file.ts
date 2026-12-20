import { canViewPrototype } from "../domain/access.ts";
import { serve } from "../domain/serving.ts";
import type {
  PrototypeFileStore,
  PrototypeRepository,
  PrototypeVersionRepository,
  SpaceAccessRepository,
} from "./ports/driven.ts";
import type { ServePrototypeFile } from "./ports/driving.ts";

export function servePrototypeFile(deps: {
  readonly prototypes: Pick<PrototypeRepository, "findById">;
  readonly access: Pick<SpaceAccessRepository, "find">;
  readonly versions: Pick<PrototypeVersionRepository, "latest">;
  readonly files: Pick<PrototypeFileStore, "read">;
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
      if (served === undefined) return { ok: false, error: "not-found" };
      if (served.kind === "redirect") return { ok: true, value: served };
      const content = () => deps.files.read(prototype.id, served.file);
      return { ok: true, value: { ...served, content } };
    },
  };
}
