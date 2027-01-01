import type { SpaceAccess } from "../domain/access.ts";
import { acting } from "../domain/agent.ts";
import type { Email } from "../domain/email.ts";
import { LIMITS } from "../domain/limits.ts";
import type { Prototype, PrototypeId } from "../domain/prototype.ts";
import type { Space } from "../domain/space.ts";
import type { VersionSummary } from "../domain/version.ts";
import { managedSpace } from "./managed-space.ts";
import type { OwningDeps } from "./owned-prototype.ts";
import type {
  PrototypeVersionRepository,
  SpaceRepository,
} from "./ports/driven.ts";
import type { ViewPrototype, ViewPrototypeVersions } from "./ports/driving.ts";

const NOT_FOUND = { ok: false, error: "prototype-not-found" } as const;

type Deps = OwningDeps & {
  readonly spaces: Pick<SpaceRepository, "findBySlugs">;
  readonly versions: Pick<PrototypeVersionRepository, "recent">;
};

// The prototype that has this id, with its space and its latest versions,
// when the person owns that space.
async function owned(
  deps: Deps,
  person: Email,
  prototypeId: PrototypeId,
): Promise<
  | {
      readonly view: {
        readonly space: Space;
        readonly prototype: Prototype;
        readonly versions: readonly VersionSummary[];
      };
      readonly access: SpaceAccess;
    }
  | undefined
> {
  const prototype = await deps.prototypes.findById(prototypeId);
  if (prototype === undefined) return undefined;
  const [space] = await deps.spaces.findBySlugs([prototype.spaceId]);
  const target = { scope: "prototype", prototypeId } as const;
  const access = await managedSpace(deps, person, prototype.spaceId, target);
  // The space is gone too when it was deleted meanwhile.
  if (space === undefined || access === undefined) return undefined;
  const versions = await deps.versions.recent(
    prototypeId,
    LIMITS.versionsPerPrototype,
  );
  return { view: { space, prototype, versions }, access };
}

export function viewPrototype(deps: Deps): ViewPrototype {
  return {
    async execute({ actor, prototypeId }) {
      const found = await owned(deps, actor, prototypeId);
      if (found === undefined) return NOT_FOUND;
      const { viewers, prototypeViewers } = found.access;
      const shared = prototypeViewers.get(prototypeId) ?? [];
      return {
        ok: true,
        value: {
          ...found.view,
          viewers: [...shared].toSorted(),
          spaceViewers: [...viewers].toSorted(),
        },
      };
    },
  };
}

export function viewPrototypeVersions(deps: Deps): ViewPrototypeVersions {
  return {
    async execute({ actor, prototypeId }) {
      const found = await owned(deps, acting(actor).person, prototypeId);
      return found === undefined ? NOT_FOUND : { ok: true, value: found.view };
    },
  };
}
