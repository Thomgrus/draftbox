import { canManageSpace } from "../domain/access.ts";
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
  readonly prototypes: Pick<PrototypeRepository, "insert" | "findBySpace">;
}): CreatePrototype {
  return {
    async execute({ actor, space, label }) {
      // Nothing changes the owner or removes a space, so this check still
      // holds when the prototype is stored.
      const access = await deps.access.find(space);
      if (access === undefined || !canManageSpace(access, actor)) {
        return { ok: false, error: "space-not-found" };
      }
      const parsedLabel = parsePrototypeLabel(label);
      if (!parsedLabel.ok) {
        return parsedLabel;
      }
      // Counted before the prototype is stored, not with it: prototypes
      // added at once can take the space past the limit.
      const held = await deps.prototypes.findBySpace(space);
      if (!mayAddPrototype(held.length)) {
        return { ok: false, error: "too-many-prototypes" };
      }
      const prototype: Prototype = {
        id: deps.ids.prototypeId(),
        spaceId: space,
        label: parsedLabel.value,
        createdAt: deps.clock.now(),
      };
      const inserted = await deps.prototypes.insert(prototype);
      if (!inserted.ok) return inserted;
      return { ok: true, value: prototype };
    },
  };
}
