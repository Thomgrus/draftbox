import { grant } from "../domain/access.ts";
import type {
  PrototypeRepository,
  SecurityJournal,
  SpaceAccessRepository,
} from "./ports/driven.ts";
import type { GrantAccess } from "./ports/driving.ts";
import { spaceHolds } from "./space-holds.ts";

export function grantAccess(deps: {
  readonly prototypes: Pick<PrototypeRepository, "findById">;
  readonly access: Pick<SpaceAccessRepository, "update">;
  readonly journal: SecurityJournal;
}): GrantAccess {
  return {
    async execute({ actor, space, email, target }) {
      if (!(await spaceHolds(deps.prototypes, space, target))) {
        return { ok: false, error: "space-not-found" };
      }
      let changes: boolean | undefined;
      const updated = await deps.access.update(space, (current) => {
        const next = grant(current, actor, email, target);
        changes = next.ok && next.value !== current;
        return next;
      });
      if (updated.ok) {
        if (changes)
          deps.journal.record({ kind: "access-granted", space, target });
        return updated;
      }
      if (updated.error === "not-owner") {
        deps.journal.record({ kind: "access-refused", space, target });
      }
      // A prototype deleted since it was looked for reads as the rest does.
      return {
        ok: false,
        error:
          updated.error === "too-many-grants"
            ? updated.error
            : "space-not-found",
      };
    },
  };
}
