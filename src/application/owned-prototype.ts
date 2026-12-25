import { canManageSpace } from "../domain/access.ts";
import type { Email } from "../domain/email.ts";
import type { Prototype, PrototypeId } from "../domain/prototype.ts";
import type {
  PrototypeRepository,
  SpaceAccessRepository,
} from "./ports/driven.ts";

// The prototype that has this id, when the actor owns its space. Nothing
// changes the owner of a space, but the prototype may be deleted right
// after: what then stores something for it finds out as it stores.
export async function ownedPrototype(
  deps: {
    readonly prototypes: Pick<PrototypeRepository, "findById">;
    readonly access: Pick<SpaceAccessRepository, "find">;
  },
  actor: Email,
  prototypeId: PrototypeId,
): Promise<Prototype | undefined> {
  const prototype = await deps.prototypes.findById(prototypeId);
  if (prototype === undefined) return undefined;
  const access = await deps.access.find(prototype.spaceId);
  return access !== undefined && canManageSpace(access, actor)
    ? prototype
    : undefined;
}
