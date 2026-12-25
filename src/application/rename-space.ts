import { canManageSpace } from "../domain/access.ts";
import { parseSpaceName } from "../domain/space.ts";
import type { SpaceAccessRepository, SpaceRepository } from "./ports/driven.ts";
import type { RenameSpace } from "./ports/driving.ts";

const NOT_FOUND = { ok: false, error: "space-not-found" } as const;

export function renameSpace(deps: {
  readonly access: Pick<SpaceAccessRepository, "find">;
  readonly spaces: Pick<SpaceRepository, "rename">;
}): RenameSpace {
  return {
    async execute({ actor, space, name }) {
      const access = await deps.access.find(space);
      if (access === undefined || !canManageSpace(access, actor)) {
        return NOT_FOUND;
      }
      const parsed = parseSpaceName(name);
      if (!parsed.ok) return parsed;
      const renamed = await deps.spaces.rename(space, parsed.value);
      return renamed ? { ok: true, value: undefined } : NOT_FOUND;
    },
  };
}
