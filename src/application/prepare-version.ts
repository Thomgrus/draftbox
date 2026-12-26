import { contentsOf } from "../domain/version.ts";
import { ownerManifest } from "./owner-manifest.ts";
import type {
  Clock,
  PrototypeFileStore,
  PrototypeRepository,
  PrototypeVersionRepository,
  SpaceAccessRepository,
} from "./ports/driven.ts";
import type { PrepareVersion } from "./ports/driving.ts";

export function prepareVersion(deps: {
  readonly prototypes: Pick<PrototypeRepository, "findById">;
  readonly access: Pick<SpaceAccessRepository, "find">;
  readonly files: Pick<PrototypeFileStore, "missing" | "uploadTarget">;
  readonly versions: Pick<PrototypeVersionRepository, "claim">;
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
      const contents = contentsOf(manifest.value);
      // Before the storage is asked: what it then has stays, and what is
      // uploaded to a target is known to the sweep.
      const claimed = await deps.versions.claim(
        command.prototypeId,
        contents.map(({ hash }) => hash),
        from,
      );
      // Deleted since the actor was known to own it.
      if (!claimed) return { ok: false, error: "prototype-not-found" };
      const missing = await deps.files.missing(command.prototypeId, contents);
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
