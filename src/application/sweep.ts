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
  Stopwatch,
} from "./ports/driven.ts";
import type { Sweep } from "./ports/driving.ts";

// Says yes until that many milliseconds have gone by since it was made,
// and no ever after, whatever the stopwatch then reads.
function within(stopwatch: Stopwatch, time: number): () => boolean {
  const from = stopwatch.elapsed();
  let over = false;
  return () => {
    over ||= stopwatch.elapsed() - from >= time;
    return !over;
  };
}

export function sweep(deps: {
  readonly prototypes: Pick<PrototypeRepository, "sweep">;
  readonly files: Pick<PrototypeFileStore, "removeAll" | "remove">;
  readonly versions: Pick<PrototypeVersionRepository, "sweep">;
  readonly sessions: Pick<SessionRepository, "deleteDead">;
  readonly passes: Pick<PassRepository, "deleteIssuedBy">;
  readonly clock: Clock;
  readonly stopwatch: Stopwatch;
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
        { claimedBy: since, removalTime: LIMITS.removalTime },
        () => {
          const maySend = within(deps.stopwatch, LIMITS.removalSendTime);
          return (id, hashes) => deps.files.remove(id, hashes, maySend);
        },
      );
      return {
        prototypes: deleted.swept,
        contents: loose.removed,
        failures: [...deleted.failures, ...loose.failures],
      };
    },
  };
}
