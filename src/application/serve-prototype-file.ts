import type {
  PrototypeFileStore,
  PrototypeVersionRepository,
} from "./ports/driven.ts";
import type { ServePrototypeFile } from "./ports/driving.ts";
import { siteOf } from "./site-of.ts";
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
      const served = await siteOf(deps.files, latest)(path);
      return served === undefined ? NO_FILE : { ok: true, value: served };
    },
  };
}
