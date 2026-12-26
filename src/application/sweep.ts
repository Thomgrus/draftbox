import { expiredSince } from "../domain/pass.ts";
import { sweptSince } from "../domain/prototype.ts";
import { deadSince } from "../domain/session.ts";
import type {
  Clock,
  PassRepository,
  PrototypeFileStore,
  PrototypeRepository,
  SessionRepository,
} from "./ports/driven.ts";
import type { Sweep } from "./ports/driving.ts";

export function sweep(deps: {
  readonly prototypes: Pick<PrototypeRepository, "sweep">;
  readonly files: Pick<PrototypeFileStore, "removeAll">;
  readonly sessions: Pick<SessionRepository, "deleteDead">;
  readonly passes: Pick<PassRepository, "deleteIssuedBy">;
  readonly clock: Clock;
}): Sweep {
  return {
    async execute() {
      const now = deps.clock.now();
      // A session that is over and a pass that expired are refused when
      // they come back, and most never do: only this removes them.
      await deps.sessions.deleteDead(deadSince(now));
      await deps.passes.deleteIssuedBy(expiredSince(now));
      const prototypes = await deps.prototypes.sweep(sweptSince(now), (id) =>
        deps.files.removeAll(id),
      );
      return { prototypes };
    },
  };
}
