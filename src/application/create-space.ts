import { foundSpaceAccess } from "../domain/access.ts";
import { parseSpaceName, type Space } from "../domain/space.ts";
import type {
  Clock,
  CreatorAllowlist,
  IdGenerator,
  SpaceRepository,
} from "./ports/driven.ts";
import type { CreateSpace } from "./ports/driving.ts";

export function createSpace(deps: {
  readonly creators: CreatorAllowlist;
  readonly ids: Pick<IdGenerator, "spaceSlug">;
  readonly clock: Clock;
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
      const space: Space = {
        slug: deps.ids.spaceSlug(),
        name: parsedName.value,
        createdAt: deps.clock.now(),
      };
      const inserted = await deps.spaces.insert(space, foundSpaceAccess(actor));
      if (!inserted.ok) return inserted;
      return { ok: true, value: space };
    },
  };
}
