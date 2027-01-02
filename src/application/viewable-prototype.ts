import { canViewPrototype } from "../domain/access.ts";
import type { Email } from "../domain/email.ts";
import type { Prototype, PrototypeId } from "../domain/prototype.ts";
import type {
  PrototypeRepository,
  SecurityJournal,
  SpaceAccessRepository,
} from "./ports/driven.ts";

type AccessDeps = { readonly access: Pick<SpaceAccessRepository, "find"> };

export type ViewingDeps = AccessDeps & {
  readonly prototypes: Pick<PrototypeRepository, "findById">;
  readonly journal: SecurityJournal;
};

// Whether the viewer was let in the prototype, or undefined when its space is
// gone, deleted since the prototype was found.
export async function isInvited(
  deps: AccessDeps,
  viewer: Email,
  { id, spaceId }: Prototype,
): Promise<boolean | undefined> {
  const access = await deps.access.find(spaceId);
  return access && canViewPrototype(access, id, viewer);
}

// As isInvited, for who reaches for the prototype: the journal is told of a
// refusal.
export async function isLetIn(
  deps: Omit<ViewingDeps, "prototypes">,
  viewer: Email,
  prototype: Prototype,
): Promise<boolean> {
  const invited = await isInvited(deps, viewer, prototype);
  if (invited === false) {
    deps.journal.record({
      kind: "access-refused",
      space: prototype.spaceId,
      target: { scope: "prototype", prototypeId: prototype.id },
    });
  }
  return invited === true;
}

// The prototype that has this id, when the viewer was let in it. That it is
// public changes nothing here.
export async function viewablePrototype(
  deps: ViewingDeps,
  viewer: Email,
  prototypeId: PrototypeId,
): Promise<Prototype | undefined> {
  const prototype = await deps.prototypes.findById(prototypeId);
  return prototype && (await isLetIn(deps, viewer, prototype))
    ? prototype
    : undefined;
}
