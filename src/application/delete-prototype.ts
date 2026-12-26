import { personBehind } from "../domain/agent.ts";
import { ownedPrototype } from "./owned-prototype.ts";
import type {
  Clock,
  PrototypeRepository,
  SpaceAccessRepository,
} from "./ports/driven.ts";
import type { DeletePrototype } from "./ports/driving.ts";

const NOT_FOUND = { ok: false, error: "prototype-not-found" } as const;

export function deletePrototype(deps: {
  readonly prototypes: Pick<PrototypeRepository, "findById" | "delete">;
  readonly access: Pick<SpaceAccessRepository, "find">;
  readonly clock: Clock;
}): DeletePrototype {
  return {
    async execute({ actor, prototypeId }) {
      const prototype = await ownedPrototype(
        deps,
        personBehind(actor),
        prototypeId,
      );
      if (prototype === undefined) return NOT_FOUND;
      const deleted = await deps.prototypes.delete(prototypeId, () =>
        deps.clock.now(),
      );
      return deleted ? { ok: true, value: undefined } : NOT_FOUND;
    },
  };
}
