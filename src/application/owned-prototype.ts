import type { Email } from "../domain/email.ts";
import type { Prototype, PrototypeId } from "../domain/prototype.ts";
import { type ManagingDeps, managedSpace } from "./managed-space.ts";
import type { PrototypeRepository } from "./ports/driven.ts";

export type OwningDeps = ManagingDeps & {
  readonly prototypes: Pick<PrototypeRepository, "findById">;
};

// The prototype that has this id, when the actor owns its space. It may be
// deleted right after.
export async function ownedPrototype(
  deps: OwningDeps,
  actor: Email,
  prototypeId: PrototypeId,
): Promise<Prototype | undefined> {
  const prototype = await deps.prototypes.findById(prototypeId);
  if (prototype === undefined) return undefined;
  const target = { scope: "prototype", prototypeId } as const;
  const access = await managedSpace(deps, actor, prototype.spaceId, target);
  return access && prototype;
}
