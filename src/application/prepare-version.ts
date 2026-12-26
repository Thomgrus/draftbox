import { contentsOf } from "../domain/version.ts";
import { ownerManifest } from "./owner-manifest.ts";
import type {
  Clock,
  PrototypeFileStore,
  PrototypeRepository,
  SpaceAccessRepository,
} from "./ports/driven.ts";
import type { PrepareVersion } from "./ports/driving.ts";

export function prepareVersion(deps: {
  readonly prototypes: Pick<PrototypeRepository, "findById">;
  readonly access: Pick<SpaceAccessRepository, "find">;
  readonly files: Pick<PrototypeFileStore, "missing" | "uploadTarget">;
  readonly clock: Clock;
}): PrepareVersion {
  return {
    async execute(command) {
      // Read before the prototype is looked for: the targets stop working
      // the upload time after an instant at which it was not deleted yet,
      // however long the rest takes.
      const from = deps.clock.now();
      const manifest = await ownerManifest(deps, command);
      if (!manifest.ok) return manifest;
      const missing = await deps.files.missing(
        command.prototypeId,
        contentsOf(manifest.value),
      );
      const uploads = await Promise.all(
        missing.map(async (content) => ({
          content,
          target: await deps.files.uploadTarget(
            command.prototypeId,
            content,
            from,
          ),
        })),
      );
      return { ok: true, value: uploads };
    },
  };
}
