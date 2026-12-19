import { contentsOf } from "../domain/version.ts";
import { ownerManifest } from "./owner-manifest.ts";
import type {
  Clock,
  PrototypeFileStore,
  PrototypeRepository,
  PrototypeVersionRepository,
  SpaceAccessRepository,
} from "./ports/driven.ts";
import type { PublishVersion } from "./ports/driving.ts";

export function publishVersion(deps: {
  readonly prototypes: Pick<PrototypeRepository, "findById">;
  readonly access: Pick<SpaceAccessRepository, "find">;
  readonly files: Pick<PrototypeFileStore, "missing">;
  readonly versions: Pick<PrototypeVersionRepository, "append">;
  readonly clock: Clock;
}): PublishVersion {
  return {
    async execute(command) {
      const manifest = await ownerManifest(deps, command);
      if (!manifest.ok) return manifest;
      const missing = await deps.files.missing(
        command.prototypeId,
        contentsOf(manifest.value),
      );
      if (missing.length > 0) {
        return { ok: false, error: "files-missing" };
      }
      const version = await deps.versions.append(
        command.prototypeId,
        manifest.value,
        deps.clock.now(),
      );
      return { ok: true, value: version };
    },
  };
}
