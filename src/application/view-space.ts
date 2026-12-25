import {
  canManageSpace,
  canViewPrototype,
  isMember,
} from "../domain/access.ts";
import type {
  PrototypeRepository,
  SpaceAccessRepository,
  SpaceRepository,
} from "./ports/driven.ts";
import type { ViewSpace } from "./ports/driving.ts";

const NOT_FOUND = { ok: false, error: "space-not-found" } as const;

export function viewSpace(deps: {
  readonly spaces: Pick<SpaceRepository, "findBySlugs">;
  readonly access: Pick<SpaceAccessRepository, "find">;
  readonly prototypes: Pick<PrototypeRepository, "findBySpace">;
}): ViewSpace {
  return {
    async execute({ actor, space: slug }) {
      const [space] = await deps.spaces.findBySlugs([slug]);
      const access = await deps.access.find(slug);
      if (space === undefined || access === undefined) return NOT_FOUND;
      const prototypes = await deps.prototypes.findBySpace(slug);
      const visible = prototypes.filter((prototype) =>
        canViewPrototype(access, prototype.id, actor),
      );
      if (visible.length === 0 && !isMember(access, actor)) return NOT_FOUND;
      return {
        ok: true,
        value: {
          space,
          owned: canManageSpace(access, actor),
          prototypes: visible.toSorted(
            (a, b) =>
              b.createdAt.getTime() - a.createdAt.getTime() ||
              a.id.localeCompare(b.id),
          ),
        },
      };
    },
  };
}
