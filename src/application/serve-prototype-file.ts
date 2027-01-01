import { serve } from "../domain/serving.ts";
import type {
  PrototypeFileStore,
  PrototypeVersionRepository,
} from "./ports/driven.ts";
import type { ServePrototypeFile } from "./ports/driving.ts";
import { type ViewingDeps, viewablePrototype } from "./viewable-prototype.ts";

const NO_FILE = { ok: false, error: "file-not-found" } as const;

export function servePrototypeFile(
  deps: ViewingDeps & {
    readonly versions: Pick<PrototypeVersionRepository, "latest">;
    readonly files: Pick<PrototypeFileStore, "read">;
  },
): ServePrototypeFile {
  return {
    async execute({ viewer, prototypeId, path }) {
      const prototype = await viewablePrototype(deps, viewer, prototypeId);
      if (prototype === undefined) {
        return { ok: false, error: "prototype-not-found" };
      }
      const latest = await deps.versions.latest(prototype.id);
      if (latest === undefined) return NO_FILE;
      const served = serve(latest.files, path);
      if (served === undefined) return NO_FILE;
      if (served.kind === "redirect") return { ok: true, value: served };
      const content = () => deps.files.read(prototype.id, served.file);
      return { ok: true, value: { ...served, content } };
    },
  };
}
