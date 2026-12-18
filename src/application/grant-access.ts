import { grant } from "../domain/access.ts";
import type { DraftRepository, SpaceAccessRepository } from "./ports/driven.ts";
import type { GrantAccess } from "./ports/driving.ts";

export function grantAccess(deps: {
  readonly drafts: Pick<DraftRepository, "findById">;
  readonly access: Pick<SpaceAccessRepository, "update">;
}): GrantAccess {
  return {
    async execute({ actor, space, email, target }) {
      if (target.scope === "draft") {
        const draft = await deps.drafts.findById(target.draft);
        if (draft?.spaceId !== space) {
          return { ok: false, error: "space-not-found" };
        }
      }
      const updated = await deps.access.update(space, (current) =>
        grant(current, actor, email, target),
      );
      return updated.ok ? updated : { ok: false, error: "space-not-found" };
    },
  };
}
