import { contentsOf } from "../domain/version.ts";
import { ownerManifest } from "./owner-manifest.ts";
import type {
  PrototypeFileStore,
  PrototypeRepository,
  SpaceAccessRepository,
} from "./ports/driven.ts";
import type { PrepareVersion } from "./ports/driving.ts";

export function prepareVersion(deps: {
  readonly prototypes: Pick<PrototypeRepository, "findById">;
  readonly access: Pick<SpaceAccessRepository, "find">;
  readonly files: Pick<PrototypeFileStore, "missing" | "uploadTarget">;
}): PrepareVersion {
  return {
    async execute(command) {
      const manifest = await ownerManifest(deps, command);
      if (!manifest.ok) return manifest;
      const missing = await deps.files.missing(
        command.prototypeId,
        contentsOf(manifest.value),
      );
      const uploads = await Promise.all(
        missing.map(async (content) => ({
          content,
          target: await deps.files.uploadTarget(command.prototypeId, content),
        })),
      );
      return { ok: true, value: uploads };
    },
  };
}
