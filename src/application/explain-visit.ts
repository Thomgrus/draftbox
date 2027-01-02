import { isPublic } from "../domain/prototype.ts";
import type { PrototypeVersionRepository } from "./ports/driven.ts";
import type { ExplainVisit } from "./ports/visiting.ts";
import { isInvited, type ViewingDeps } from "./viewable-prototype.ts";

const NOT_FOUND = { ok: false, error: "prototype-not-found" } as const;

export function explainVisit(
  deps: Omit<ViewingDeps, "journal"> & {
    readonly versions: Pick<PrototypeVersionRepository, "recent">;
    readonly publicLinks: boolean;
  },
): ExplainVisit {
  return {
    async execute({ visitor, prototypeId }) {
      const prototype = await deps.prototypes.findById(prototypeId);
      if (prototype === undefined) return NOT_FOUND;
      const invited =
        visitor.kind === "person" &&
        (await isInvited(deps, visitor.email, prototype)) === true;
      if (!invited && !isPublic(prototype, deps.publicLinks)) return NOT_FOUND;
      const versions = await deps.versions.recent(prototypeId, 1);
      return {
        ok: true,
        value: {
          label: invited ? prototype.label : undefined,
          published: versions.length > 0,
        },
      };
    },
  };
}
