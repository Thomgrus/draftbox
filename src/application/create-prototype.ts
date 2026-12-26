import { canManageSpace } from "../domain/access.ts";
import { personBehind } from "../domain/agent.ts";
import {
  mayAddPrototype,
  type Prototype,
  parsePrototypeLabel,
} from "../domain/prototype.ts";
import type {
  Clock,
  IdGenerator,
  PrototypeRepository,
  SpaceAccessRepository,
} from "./ports/driven.ts";
import type { CreatePrototype } from "./ports/driving.ts";

export function createPrototype(deps: {
  readonly access: Pick<SpaceAccessRepository, "find">;
  readonly ids: Pick<IdGenerator, "prototypeId">;
  readonly clock: Clock;
  readonly prototypes: Pick<PrototypeRepository, "insert">;
}): CreatePrototype {
  return {
    async execute({ actor, space, label }) {
      // Nothing changes the owner of a space, but the space may be deleted
      // right after: storing the prototype then finds none.
      const access = await deps.access.find(space);
      if (
        access === undefined ||
        !canManageSpace(access, personBehind(actor))
      ) {
        return { ok: false, error: "space-not-found" };
      }
      const parsedLabel = parsePrototypeLabel(label);
      if (!parsedLabel.ok) {
        return parsedLabel;
      }
      const prototype: Prototype = {
        id: deps.ids.prototypeId(),
        spaceId: space,
        label: parsedLabel.value,
        createdAt: deps.clock.now(),
      };
      const inserted = await deps.prototypes.insert(prototype, mayAddPrototype);
      if (!inserted.ok) return inserted;
      return { ok: true, value: prototype };
    },
  };
}
