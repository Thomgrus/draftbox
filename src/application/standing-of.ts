import type {
  CreatorAllowlist,
  SpaceAccessRepository,
} from "./ports/driven.ts";
import type { StandingOf } from "./ports/driving.ts";

export function standingOf(deps: {
  readonly creators: CreatorAllowlist;
  readonly access: Pick<SpaceAccessRepository, "rolesOf">;
}): StandingOf {
  return {
    async execute({ actor }) {
      if (deps.creators.includes(actor)) return "creator";
      const roles = await deps.access.rolesOf(actor);
      return [...roles.values()].includes("owner") ? "owner" : "neither";
    },
  };
}
