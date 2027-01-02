import type { Email } from "../domain/email.ts";
import { isPublic, newestFirst } from "../domain/prototype.ts";
import { type ManagingDeps, managedSpace } from "./managed-space.ts";
import type { PrototypeRepository, SpaceRepository } from "./ports/driven.ts";
import type { ListSpaceAccess } from "./ports/driving.ts";

const NOT_FOUND = { ok: false, error: "space-not-found" } as const;

function inOrder(emails: ReadonlySet<Email> | undefined): readonly Email[] {
  return [...(emails ?? [])].toSorted();
}

export function listSpaceAccess(
  deps: ManagingDeps & {
    readonly spaces: Pick<SpaceRepository, "findBySlugs">;
    readonly prototypes: Pick<PrototypeRepository, "findBySpace">;
    readonly publicLinks: boolean;
  },
): ListSpaceAccess {
  return {
    async execute({ actor, space: slug }) {
      const [space] = await deps.spaces.findBySlugs([slug]);
      const access = await managedSpace(deps, actor, slug);
      if (space === undefined || access === undefined) return NOT_FOUND;
      const prototypes = newestFirst(await deps.prototypes.findBySpace(slug));
      return {
        ok: true,
        value: {
          space,
          viewers: inOrder(access.viewers),
          openToAnyone: prototypes.filter((prototype) =>
            isPublic(prototype, deps.publicLinks),
          ),
          shares: prototypes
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
