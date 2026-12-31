import { parseSpaceName } from "../domain/space.ts";
import { type ManagingDeps, managedSpace } from "./managed-space.ts";
import type { SpaceRepository } from "./ports/driven.ts";
import type { RenameSpace } from "./ports/driving.ts";

const NOT_FOUND = { ok: false, error: "space-not-found" } as const;

export function renameSpace(
  deps: ManagingDeps & {
    readonly spaces: Pick<SpaceRepository, "rename">;
  },
): RenameSpace {
  return {
    async execute({ actor, space, name }) {
      const access = await managedSpace(deps, actor, space);
      if (access === undefined) return NOT_FOUND;
      const parsed = parseSpaceName(name);
      if (!parsed.ok) return parsed;
      const renamed = await deps.spaces.rename(space, parsed.value);
      return renamed ? { ok: true, value: undefined } : NOT_FOUND;
    },
  };
}
