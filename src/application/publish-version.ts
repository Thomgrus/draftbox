import { acting } from "../domain/agent.ts";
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
  readonly versions: Pick<PrototypeVersionRepository, "removal" | "publish">;
  readonly clock: Clock;
}): PublishVersion {
  return {
    async execute(command) {
      const manifest = await ownerManifest(deps, command);
      if (!manifest.ok) return manifest;
      // Read before the storage is asked: what it is found to hold is
      // known to be there for as long as this has not changed.
      const seen = await deps.versions.removal(command.prototypeId);
      // Deleted since the actor was known to own it.
      if (seen === undefined) {
        return { ok: false, error: "prototype-not-found" };
      }
      const missing = await deps.files.missing(
        command.prototypeId,
        contentsOf(manifest.value),
      );
      if (missing.length > 0) {
        return { ok: false, error: "files-missing" };
      }
      const publication = {
        prototypeId: command.prototypeId,
        files: manifest.value,
        createdAt: deps.clock.now(),
        client: acting(command.actor).client,
      };
      return deps.versions.publish(
        command.prototypeId,
        (latest) => versionAfter(latest, publication),
        seen,
        LIMITS.versionsPerPrototype,
      );
    },
  };
}
