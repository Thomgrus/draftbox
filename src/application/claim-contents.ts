import type { Result } from "../domain/result.ts";
import {
  contentsOf,
  type ManifestError,
  type VersionFile,
} from "../domain/version.ts";
import { ownerManifest } from "./owner-manifest.ts";
import type {
  Clock,
  PrototypeFileStore,
  PrototypeRepository,
  PrototypeVersionRepository,
  SpaceAccessRepository,
} from "./ports/driven.ts";
import type { VersionCommand } from "./ports/driving.ts";

export type ClaimDeps = {
  readonly prototypes: Pick<PrototypeRepository, "findById">;
  readonly access: Pick<SpaceAccessRepository, "find">;
  readonly files: Pick<PrototypeFileStore, "missing">;
  readonly versions: Pick<PrototypeVersionRepository, "claim">;
  readonly clock: Clock;
};

// Claims every content of a version command, and tells which of them the
// prototype does not hold, with the instant that the claim, and so the time
// that they have to reach the storage, is counted from.
export async function claimContents(
  deps: ClaimDeps,
  command: VersionCommand,
): Promise<
  Result<
    { readonly missing: readonly VersionFile[]; readonly from: Date },
    "prototype-not-found" | "removal-under-way" | ManifestError
  >
> {
  // Read before the prototype is looked for: what is sent stops being taken
  // the upload time after an instant at which it was not deleted yet,
  // however long the rest takes.
  const from = deps.clock.now();
  const manifest = await ownerManifest(deps, command);
  if (!manifest.ok) return manifest;
  const contents = contentsOf(manifest.value);
  // Before the storage is asked: what it then has stays, and what is sent
  // there is known to the sweep.
  const claimed = await deps.versions.claim(
    command.prototypeId,
    contents.map(({ hash }) => hash),
    from,
  );
  if (!claimed.ok) return claimed;
  const missing = await deps.files.missing(command.prototypeId, contents);
  return { ok: true, value: { missing, from } };
}
