import type { AccessTarget } from "../domain/access.ts";
import type { SpaceSlug } from "../domain/space.ts";
import type { PrototypeRepository } from "./ports/driven.ts";

// Whether space holds what target names: the whole space always does, and
// a prototype that does not exist is held by none.
export async function spaceHolds(
  prototypes: Pick<PrototypeRepository, "findById">,
  space: SpaceSlug,
  target: AccessTarget,
): Promise<boolean> {
  if (target.scope === "space") return true;
  const prototype = await prototypes.findById(target.prototypeId);
  return prototype?.spaceId === space;
}
