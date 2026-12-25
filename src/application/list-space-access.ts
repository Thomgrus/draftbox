import { canManageSpace } from "../domain/access.ts";
import type { Email } from "../domain/email.ts";
import { newestFirst } from "../domain/prototype.ts";
import type {
  PrototypeRepository,
  SpaceAccessRepository,
  SpaceRepository,
} from "./ports/driven.ts";
import type { ListSpaceAccess } from "./ports/driving.ts";

const NOT_FOUND = { ok: false, error: "space-not-found" } as const;

function inOrder(emails: ReadonlySet<Email> | undefined): readonly Email[] {
  return [...(emails ?? [])].toSorted();
}

export function listSpaceAccess(deps: {
  readonly spaces: Pick<SpaceRepository, "findBySlugs">;
  readonly access: Pick<SpaceAccessRepository, "find">;
  readonly prototypes: Pick<PrototypeRepository, "findBySpace">;
}): ListSpaceAccess {
  return {
    async execute({ actor, space: slug }) {
      const [space] = await deps.spaces.findBySlugs([slug]);
      const access = await deps.access.find(slug);
      if (space === undefined || access === undefined) return NOT_FOUND;
      if (!canManageSpace(access, actor)) return NOT_FOUND;
      const prototypes = await deps.prototypes.findBySpace(slug);
      return {
        ok: true,
        value: {
          space,
          viewers: inOrder(access.viewers),
          shares: newestFirst(prototypes)
            .map((prototype) => ({
              prototype,
              viewers: inOrder(access.prototypeViewers.get(prototype.id)),
            }))
            .filter(({ viewers }) => viewers.length > 0),
        },
      };
    },
  };
}
