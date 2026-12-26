import { LIMITS } from "../domain/limits.ts";
import { contentsOf, versionAfter } from "../domain/version.ts";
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
  readonly versions: Pick<PrototypeVersionRepository, "publish">;
  readonly clock: Clock;
}): PublishVersion {
  return {
    async execute(command) {
      const manifest = await ownerManifest(deps, command);
      if (!manifest.ok) return manifest;
      const publication = {
        prototypeId: command.prototypeId,
        files: manifest.value,
        createdAt: deps.clock.now(),
      };
      return deps.versions.publish(
        command.prototypeId,
        (latest) => versionAfter(latest, publication),
        async (version) => {
          const missing = await deps.files.missing(
            version.prototypeId,
            contentsOf(version.files),
          );
          return missing.length === 0;
        },
        LIMITS.versionsPerPrototype,
      );
    },
  };
}
