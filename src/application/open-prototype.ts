import type { Email } from "../domain/email.ts";
import type { OpenTo, PrototypeId } from "../domain/prototype.ts";
import { type OwningDeps, ownedPrototype } from "./owned-prototype.ts";
import type { Clock, PrototypeRepository } from "./ports/driven.ts";
import type { MakePrivate, MakePublic } from "./ports/driving.ts";

type Deps = OwningDeps & {
  readonly prototypes: Pick<PrototypeRepository, "open">;
};

const DONE = { ok: true, value: undefined } as const;
const NOT_FOUND = { ok: false, error: "prototype-not-found" } as const;

// Opens the prototype so for its owner, and tells the journal of it when that
// changed something.
async function opened(
  deps: Deps,
  actor: Email,
  prototypeId: PrototypeId,
  openTo: OpenTo,
) {
  const prototype = await ownedPrototype(deps, actor, prototypeId);
  if (prototype === undefined) return NOT_FOUND;
  if (await deps.prototypes.open(prototypeId, actor, openTo)) {
    deps.journal.record({
      kind: openTo.kind === "anyone" ? "made-public" : "made-private",
      space: prototype.spaceId,
      prototypeId,
    });
  }
  return DONE;
}

export function makePublic(
  deps: Deps & { readonly clock: Clock; readonly publicLinks: boolean },
): MakePublic {
  return {
    async execute({ actor, prototypeId }) {
      if (!deps.publicLinks) return { ok: false, error: "public-links-off" };
      const since = deps.clock.now();
      return opened(deps, actor, prototypeId, { kind: "anyone", since });
    },
  };
}

export function makePrivate(deps: Deps): MakePrivate {
  return {
    execute: ({ actor, prototypeId }) =>
      opened(deps, actor, prototypeId, { kind: "invited" }),
  };
}
