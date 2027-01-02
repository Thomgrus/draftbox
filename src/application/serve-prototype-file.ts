import { isPublic, type Prototype } from "../domain/prototype.ts";
import type { Visitor } from "../domain/visitor.ts";
import type {
  PrototypeFileStore,
  PrototypeVersionRepository,
} from "./ports/driven.ts";
import type { ServePrototypeFile } from "./ports/visiting.ts";
import { siteOf } from "./site-of.ts";
import { isLetIn, type ViewingDeps } from "./viewable-prototype.ts";

const NO_PROTOTYPE = { ok: false, error: "prototype-not-found" } as const;
const NO_FILE = { ok: false, error: "file-not-found" } as const;

type Deps = ViewingDeps & {
  readonly versions: Pick<PrototypeVersionRepository, "latest">;
  readonly files: Pick<PrototypeFileStore, "read">;
  readonly publicLinks: boolean;
};

// Nobody is refused a public prototype, so nothing of who comes to one is
// looked at.
async function opensTo(deps: Deps, visitor: Visitor, prototype: Prototype) {
  return (
    isPublic(prototype, deps.publicLinks) ||
    (visitor.kind === "person" &&
      (await isLetIn(deps, visitor.email, prototype)))
  );
}

export function servePrototypeFile(deps: Deps): ServePrototypeFile {
  return {
    async execute({ visitor, prototypeId, path }) {
      const prototype = await deps.prototypes.findById(prototypeId);
      if (prototype === undefined) return NO_PROTOTYPE;
      if (!(await opensTo(deps, visitor, prototype))) return NO_PROTOTYPE;
      const latest = await deps.versions.latest(prototype.id);
      if (latest === undefined) return NO_FILE;
      const served = await siteOf(deps.files, latest)(path);
      return served === undefined ? NO_FILE : { ok: true, value: served };
    },
  };
}
