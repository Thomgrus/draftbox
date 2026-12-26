import { personBehind } from "../domain/agent.ts";
import type { Result } from "../domain/result.ts";
import {
  type Manifest,
  type ManifestError,
  parseManifest,
} from "../domain/version.ts";
import { ownedPrototype } from "./owned-prototype.ts";
import type {
  PrototypeRepository,
  SpaceAccessRepository,
} from "./ports/driven.ts";
import type { VersionCommand } from "./ports/driving.ts";

// The manifest of a version command, once the actor is known to own the
// prototype's space.
export async function ownerManifest(
  deps: {
    readonly prototypes: Pick<PrototypeRepository, "findById">;
    readonly access: Pick<SpaceAccessRepository, "find">;
  },
  { actor, prototypeId, files }: VersionCommand,
): Promise<Result<Manifest, "prototype-not-found" | ManifestError>> {
  const prototype = await ownedPrototype(
    deps,
    personBehind(actor),
    prototypeId,
  );
  if (prototype === undefined) {
    return { ok: false, error: "prototype-not-found" };
  }
  return parseManifest(files);
}
