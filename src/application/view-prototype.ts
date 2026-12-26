import { canManageSpace } from "../domain/access.ts";
import { personBehind } from "../domain/agent.ts";
import { LIMITS } from "../domain/limits.ts";
import type {
  PrototypeRepository,
  PrototypeVersionRepository,
  SpaceAccessRepository,
  SpaceRepository,
} from "./ports/driven.ts";
import type { ViewPrototype } from "./ports/driving.ts";

const NOT_FOUND = { ok: false, error: "prototype-not-found" } as const;

export function viewPrototype(deps: {
  readonly prototypes: Pick<PrototypeRepository, "findById">;
  readonly spaces: Pick<SpaceRepository, "findBySlugs">;
  readonly access: Pick<SpaceAccessRepository, "find">;
  readonly versions: Pick<PrototypeVersionRepository, "recent">;
}): ViewPrototype {
  return {
    async execute({ actor, prototypeId }) {
      const prototype = await deps.prototypes.findById(prototypeId);
      if (prototype === undefined) return NOT_FOUND;
      const [space] = await deps.spaces.findBySlugs([prototype.spaceId]);
      const access = await deps.access.find(prototype.spaceId);
      // Either is gone when the space was deleted meanwhile.
      if (space === undefined || access === undefined) return NOT_FOUND;
      if (!canManageSpace(access, personBehind(actor))) return NOT_FOUND;
      const viewers = access.prototypeViewers.get(prototypeId) ?? [];
      return {
        ok: true,
        value: {
          space,
          prototype,
          viewers: [...viewers].toSorted(),
          versions: await deps.versions.recent(
            prototypeId,
            LIMITS.versionsPerPrototype,
          ),
        },
      };
    },
  };
}
