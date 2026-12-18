import { canViewPrototype, roleOf } from "../domain/access.ts";
import type {
  PrototypeRepository,
  SpaceAccessRepository,
} from "./ports/driven.ts";
import type { ListSpacePrototypes } from "./ports/driving.ts";

export function listSpacePrototypes(deps: {
  readonly access: Pick<SpaceAccessRepository, "find">;
  readonly prototypes: Pick<PrototypeRepository, "findBySpace">;
}): ListSpacePrototypes {
  return {
    async execute({ actor, space }) {
      const access = await deps.access.find(space);
      if (access === undefined) {
        return { ok: false, error: "space-not-found" };
      }
      const prototypes = await deps.prototypes.findBySpace(space);
      const visible = prototypes.filter((prototype) =>
        canViewPrototype(access, prototype.id, actor),
      );
      if (visible.length === 0 && roleOf(access, actor) === undefined) {
        return { ok: false, error: "space-not-found" };
      }
      return {
        ok: true,
        value: visible.toSorted(
          (a, b) =>
            b.createdAt.getTime() - a.createdAt.getTime() ||
            a.id.localeCompare(b.id),
        ),
      };
    },
  };
}
