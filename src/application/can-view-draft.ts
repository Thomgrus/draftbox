import { canViewDraft as allowsViewing } from "../domain/access.ts";
import type {
  AccessRepository,
  DraftRepository,
  SpaceRepository,
} from "./ports/driven.ts";
import type { CanViewDraft } from "./ports/driving.ts";

export function canViewDraft(deps: {
  readonly spaces: Pick<SpaceRepository, "findBySlug">;
  readonly drafts: Pick<DraftRepository, "findById">;
  readonly access: Pick<AccessRepository, "listByEmail">;
}): CanViewDraft {
  return {
    async execute({ viewer, draft: draftId }) {
      const draft = await deps.drafts.findById(draftId);
      if (draft === undefined) return false;
      const space = await deps.spaces.findBySlug(draft.spaceId);
      if (space === undefined) return false;
      const grants = await deps.access.listByEmail(viewer);
      return allowsViewing(space, draft, viewer, grants);
    },
  };
}
