import { acting } from "../domain/agent.ts";
import {
  mayAddPrototype,
  type NewPrototype,
  parsePrototypeLabel,
} from "../domain/prototype.ts";
import { type ManagingDeps, managedSpace } from "./managed-space.ts";
import type {
  Clock,
  IdGenerator,
  PrototypeRepository,
} from "./ports/driven.ts";
import type { CreatePrototype } from "./ports/driving.ts";

export function createPrototype(
  deps: ManagingDeps & {
    readonly ids: Pick<IdGenerator, "prototypeId">;
    readonly clock: Clock;
    readonly prototypes: Pick<PrototypeRepository, "insert">;
  },
): CreatePrototype {
  return {
    async execute({ actor, space, label }) {
      const access = await managedSpace(deps, acting(actor).person, space);
      if (access === undefined) return { ok: false, error: "space-not-found" };
      const parsedLabel = parsePrototypeLabel(label);
      if (!parsedLabel.ok) {
        return parsedLabel;
      }
      const prototype: NewPrototype = {
        id: deps.ids.prototypeId(),
        spaceId: space,
        label: parsedLabel.value,
        createdAt: deps.clock.now(),
        openTo: { kind: "invited" },
      };
      const inserted = await deps.prototypes.insert(prototype, mayAddPrototype);
      if (!inserted.ok) return inserted;
      return { ok: true, value: prototype };
    },
  };
}
