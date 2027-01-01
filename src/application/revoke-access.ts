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
      let changed: boolean | undefined;
      const updated = await deps.access.update(space, (current) => {
        const next = revoke(current, actor, email, target);
        changed = next.ok && next.value !== current;
        return next;
      });
      if (updated.ok) {
        if (changed)
          deps.journal.record({ kind: "access-revoked", space, target });
        return { ok: true, value: { changed: changed === true } };
      }
      if (updated.error === "not-owner") {
        deps.journal.record({ kind: "access-refused", space, target });
      }
      // A prototype deleted since it was looked for reads as the rest does.
      return { ok: false, error: "space-not-found" };
    },
  };
}
