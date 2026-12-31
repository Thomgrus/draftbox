import { acting } from "../domain/agent.ts";
import { mayFoundSpace, parseSpaceName, type Space } from "../domain/space.ts";
import type {
  Clock,
  CreatorAllowlist,
  IdGenerator,
  SecurityJournal,
  SpaceRepository,
} from "./ports/driven.ts";
import type { CreateSpace } from "./ports/driving.ts";

export function createSpace(deps: {
  readonly creators: CreatorAllowlist;
  readonly ids: Pick<IdGenerator, "spaceSlug">;
  readonly clock: Clock;
  readonly spaces: Pick<SpaceRepository, "insert">;
  readonly journal: SecurityJournal;
}): CreateSpace {
  return {
    async execute({ actor, name }) {
      const { person, client } = acting(actor);
      if (!deps.creators.includes(person)) {
        deps.journal.record({ kind: "founding-refused", client });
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
      const inserted = await deps.spaces.insert(space, person, mayFoundSpace);
      if (!inserted.ok) return inserted;
      if (client !== undefined) {
        deps.journal.record({
          kind: "agent-founded",
          client,
          space: space.slug,
        });
      }
      return { ok: true, value: space };
    },
  };
}
