import { LIMITS } from "../domain/limits.ts";
import { expiredSince } from "../domain/pass.ts";
import { sweptSince } from "../domain/prototype.ts";
import { deadSince } from "../domain/session.ts";
import type {
  Clock,
  PassRepository,
  PrototypeFileStore,
  PrototypeRepository,
  PrototypeVersionRepository,
  SessionRepository,
} from "./ports/driven.ts";
import type { Sweep } from "./ports/driving.ts";

export function sweep(deps: {
  readonly prototypes: Pick<PrototypeRepository, "sweep">;
  readonly files: Pick<PrototypeFileStore, "removeAll" | "remove">;
  readonly versions: Pick<PrototypeVersionRepository, "sweep">;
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
      const since = sweptSince(now);
      const deleted = await deps.prototypes.sweep(since, (id) =>
        deps.files.removeAll(id),
      );
      const loose = await deps.versions.sweep(
        {
          claimedBy: since,
          // Read anew for each prototype: what came before may have lasted
          // long, and the time a removal has is counted from here.
          at() {
            const at = deps.clock.now();
            return {
              now: at,
              abandonedBy: new Date(at.getTime() - LIMITS.removalTime),
            };
          },
        },
        (id, hashes, markedAt) =>
          deps.files.remove(
            id,
            hashes,
            () =>
              deps.clock.now().getTime() - markedAt.getTime() <
              LIMITS.removalSendTime,
          ),
      );
      return {
        prototypes: deleted.swept,
        contents: loose.removed,
        failures: [...deleted.failures, ...loose.failures],
      };
    },
  };
}
