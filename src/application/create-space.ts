import { parseSpaceName } from "../domain/space.ts";
import type {
  AccessRepository,
  Clock,
  CreatorAllowlist,
  IdGenerator,
  SpaceRepository,
} from "./ports/driven.ts";
import type { CreateSpace } from "./ports/driving.ts";

export function createSpace(deps: {
  readonly creators: CreatorAllowlist;
  readonly ids: IdGenerator;
  readonly clock: Clock;
  readonly spaces: Pick<SpaceRepository, "insert">;
  readonly access: Pick<AccessRepository, "save">;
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
      const space = {
        slug: deps.ids.spaceSlug(),
        name: parsedName.value,
        owner: actor,
        createdAt: deps.clock.now(),
      };
      const inserted = await deps.spaces.insert(space);
      // A taken slug is someone else's space: owning it would hijack it.
      if (!inserted.ok) return inserted;
      await deps.access.save({
        email: actor,
        scope: "space",
        space: space.slug,
        role: "owner",
      });
      return { ok: true, value: space };
    },
  };
}
