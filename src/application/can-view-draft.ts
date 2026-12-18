import { canViewDraft as allowsViewing } from "../domain/access.ts";
import type { DraftRepository, SpaceAccessRepository } from "./ports/driven.ts";
import type { CanViewDraft } from "./ports/driving.ts";

export function canViewDraft(deps: {
  readonly drafts: Pick<DraftRepository, "findById">;
  readonly access: Pick<SpaceAccessRepository, "find">;
}): CanViewDraft {
  return {
    async execute({ viewer, draft: draftId }) {
      const draft = await deps.drafts.findById(draftId);
      if (draft === undefined) return false;
      const access = await deps.access.find(draft.spaceId);
      if (access === undefined) return false;
      return allowsViewing(access, draft.id, viewer);
    },
  };
}
