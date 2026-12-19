import { canManageSpace } from "../domain/access.ts";
import type { Result } from "../domain/result.ts";
import {
  type Manifest,
  type ManifestError,
  parseManifest,
} from "../domain/version.ts";
import type {
  PrototypeRepository,
  SpaceAccessRepository,
} from "./ports/driven.ts";
import type { VersionCommand } from "./ports/driving.ts";

// The manifest of a version command, once the actor is known to own the
// prototype's space. Nothing changes the owner or removes a prototype, so the
// check still holds when the caller acts on it.
export async function ownerManifest(
  deps: {
    readonly prototypes: Pick<PrototypeRepository, "findById">;
    readonly access: Pick<SpaceAccessRepository, "find">;
  },
  { actor, prototypeId, files }: VersionCommand,
): Promise<Result<Manifest, "prototype-not-found" | ManifestError>> {
  const prototype = await deps.prototypes.findById(prototypeId);
  if (prototype === undefined) {
    return { ok: false, error: "prototype-not-found" };
  }
  const access = await deps.access.find(prototype.spaceId);
  if (access === undefined || !canManageSpace(access, actor)) {
    return { ok: false, error: "prototype-not-found" };
  }
  return parseManifest(files);
}
