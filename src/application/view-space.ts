import {
  canManageSpace,
  canViewPrototype,
  isMember,
} from "../domain/access.ts";
import { acting } from "../domain/agent.ts";
import { newestFirst } from "../domain/prototype.ts";
import { lastPublishedFirst } from "../domain/version.ts";
import { type ManagingDeps, managedSpace } from "./managed-space.ts";
import type {
  PrototypeRepository,
  PrototypeVersionRepository,
  SecurityJournal,
  SpaceAccessRepository,
  SpaceRepository,
} from "./ports/driven.ts";
import type { ViewOwnedSpace, ViewSpace } from "./ports/driving.ts";

const NOT_FOUND = { ok: false, error: "space-not-found" } as const;

export function viewSpace(deps: {
  readonly spaces: Pick<SpaceRepository, "findBySlugs">;
  readonly access: Pick<SpaceAccessRepository, "find">;
  readonly prototypes: Pick<PrototypeRepository, "findBySpace">;
  readonly versions: Pick<PrototypeVersionRepository, "latestOfEach">;
  readonly journal: SecurityJournal;
}): ViewSpace {
  return {
    async execute({ actor, space: slug }) {
      const { person } = acting(actor);
      const [space] = await deps.spaces.findBySlugs([slug]);
      const access = await deps.access.find(slug);
      if (space === undefined || access === undefined) return NOT_FOUND;
      const prototypes = await deps.prototypes.findBySpace(slug);
      const visible = prototypes.filter((prototype) =>
        canViewPrototype(access, prototype.id, person),
      );
      if (visible.length === 0 && !isMember(access, person)) {
        deps.journal.record({
          kind: "access-refused",
          space: slug,
          target: { scope: "space" },
        });
        return NOT_FOUND;
      }
      const latest = await deps.versions.latestOfEach(
        visible.map(({ id }) => id),
      );
      return {
        ok: true,
        value: {
          space,
          owned: canManageSpace(access, person),
          prototypes: lastPublishedFirst(
            newestFirst(visible).map((prototype) => ({
              ...prototype,
              latest: latest.get(prototype.id),
            })),
            (prototype) => prototype.latest?.createdAt,
          ),
        },
      };
    },
  };
}

export function viewOwnedSpace(
  deps: ManagingDeps & {
    readonly spaces: Pick<SpaceRepository, "findBySlugs">;
    readonly prototypes: Pick<PrototypeRepository, "findBySpace">;
  },
): ViewOwnedSpace {
  return {
    async execute({ actor, space: slug }) {
      const [space] = await deps.spaces.findBySlugs([slug]);
      const access = await managedSpace(deps, actor, slug);
      if (space === undefined || access === undefined) return NOT_FOUND;
      const prototypes = await deps.prototypes.findBySpace(slug);
      return {
        ok: true,
        value: { space, prototypes: newestFirst(prototypes) },
      };
    },
  };
}
