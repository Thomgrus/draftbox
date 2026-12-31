import { acting } from "../domain/agent.ts";
import type { Result } from "../domain/result.ts";
import {
  type Manifest,
  type ManifestError,
  parseManifest,
} from "../domain/version.ts";
import { type OwningDeps, ownedPrototype } from "./owned-prototype.ts";
import type { VersionCommand } from "./ports/driving.ts";

// The manifest of a version command, once the actor is known to own the
// prototype's space.
export async function ownerManifest(
  deps: OwningDeps,
  { actor, prototypeId, files }: VersionCommand,
): Promise<Result<Manifest, "prototype-not-found" | ManifestError>> {
  const prototype = await ownedPrototype(
    deps,
    acting(actor).person,
    prototypeId,
  );
  if (prototype === undefined) {
    return { ok: false, error: "prototype-not-found" };
  }
  return parseManifest(files);
}
