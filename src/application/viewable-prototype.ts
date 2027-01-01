import { canViewPrototype } from "../domain/access.ts";
import type { Email } from "../domain/email.ts";
import type { Prototype, PrototypeId } from "../domain/prototype.ts";
import type {
  PrototypeRepository,
  SecurityJournal,
  SpaceAccessRepository,
} from "./ports/driven.ts";

export type ViewingDeps = {
  readonly prototypes: Pick<PrototypeRepository, "findById">;
  readonly access: Pick<SpaceAccessRepository, "find">;
  readonly journal: SecurityJournal;
};

// The prototype that has this id, and whether the viewer may view it.
export async function lookedAt(
  deps: Omit<ViewingDeps, "journal">,
  viewer: Email,
  prototypeId: PrototypeId,
): Promise<
  { readonly prototype: Prototype; readonly viewable: boolean } | undefined
> {
  const prototype = await deps.prototypes.findById(prototypeId);
  if (prototype === undefined) return undefined;
  const access = await deps.access.find(prototype.spaceId);
  if (access === undefined) return undefined;
  const viewable = canViewPrototype(access, prototypeId, viewer);
  return { prototype, viewable };
}

// The prototype that has this id, when the viewer may view it.
export async function viewablePrototype(
  deps: ViewingDeps,
  viewer: Email,
  prototypeId: PrototypeId,
): Promise<Prototype | undefined> {
  const found = await lookedAt(deps, viewer, prototypeId);
  if (found === undefined) return undefined;
  const { prototype, viewable } = found;
  if (viewable) return prototype;
  deps.journal.record({
    kind: "access-refused",
    space: prototype.spaceId,
    target: { scope: "prototype", prototypeId },
  });
  return undefined;
}
