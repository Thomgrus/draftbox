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
  readonly spaces: Pick<SpaceRepository, "save">;
}): CreateSpace {
  return {
    async execute({ actor, name }) {
      if (!deps.creators.includes(actor)) {
        return { ok: false, error: "creator-not-allowed" };
      }
      const space = {
        slug: deps.ids.spaceSlug(),
        name,
        owner: actor,
        createdAt: deps.clock.now(),
      };
      await deps.spaces.save(space);
      return { ok: true, value: space };
    },
  };
}
