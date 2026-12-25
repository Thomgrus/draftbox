import type { CreatorAllowlist } from "./ports/driven.ts";
import type { CanCreateSpace } from "./ports/driving.ts";

export function canCreateSpace(deps: {
  readonly creators: CreatorAllowlist;
}): CanCreateSpace {
  return { execute: ({ actor }) => deps.creators.includes(actor) };
}
