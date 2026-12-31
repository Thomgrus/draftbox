import { revoke } from "../domain/access.ts";
import type {
  PrototypeRepository,
  SecurityJournal,
  SpaceAccessRepository,
} from "./ports/driven.ts";
import type { RevokeAccess } from "./ports/driving.ts";
import { spaceHolds } from "./space-holds.ts";

export function revokeAccess(deps: {
  readonly prototypes: Pick<PrototypeRepository, "findById">;
  readonly access: Pick<SpaceAccessRepository, "update">;
  readonly journal: SecurityJournal;
}): RevokeAccess {
  return {
    async execute({ actor, space, email, target }) {
      if (!(await spaceHolds(deps.prototypes, space, target))) {
        return { ok: false, error: "space-not-found" };
      }
      const updated = await deps.access.update(space, (current) =>
        revoke(current, actor, email, target),
      );
      if (updated.ok) {
        deps.journal.record({ kind: "access-revoked", space, target });
        return updated;
      }
      if (updated.error === "not-owner") {
        deps.journal.record({ kind: "access-refused", space, target });
      }
      // A prototype deleted since it was looked for reads as the rest does.
      return { ok: false, error: "space-not-found" };
    },
  };
}
