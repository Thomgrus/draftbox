import { mayFoundSpace, parseSpaceName, type Space } from "../domain/space.ts";
import type {
  Clock,
  CreatorAllowlist,
  IdGenerator,
  SpaceAccessRepository,
  SpaceRepository,
} from "./ports/driven.ts";
import type { CreateSpace } from "./ports/driving.ts";

export function createSpace(deps: {
  readonly creators: CreatorAllowlist;
  readonly ids: Pick<IdGenerator, "spaceSlug">;
  readonly clock: Clock;
  readonly access: Pick<SpaceAccessRepository, "rolesOf">;
  readonly spaces: Pick<SpaceRepository, "insert">;
}): CreateSpace {
  return {
    async execute({ actor, name }) {
      if (!deps.creators.includes(actor)) {
        return { ok: false, error: "creator-not-allowed" };
      }
      const parsedName = parseSpaceName(name);
      if (!parsedName.ok) {
        return parsedName;
      }
      // Counted before the space is stored, not with it: spaces founded at
      // once can take their owner past the limit.
      const roles = await deps.access.rolesOf(actor);
      const owned = [...roles.values()].filter((role) => role === "owner");
      if (!mayFoundSpace(owned.length)) {
        return { ok: false, error: "too-many-spaces" };
      }
      const space: Space = {
        slug: deps.ids.spaceSlug(),
        name: parsedName.value,
        createdAt: deps.clock.now(),
      };
      const inserted = await deps.spaces.insert(space, actor);
      if (!inserted.ok) return inserted;
      return { ok: true, value: space };
    },
  };
}
