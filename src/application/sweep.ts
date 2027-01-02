import { LIMITS } from "../domain/limits.ts";
import { expiredSince } from "../domain/pass.ts";
import { sweptSince } from "../domain/prototype.ts";
import { deadSince } from "../domain/session.ts";
import type {
  AccessProposalRepository,
  AgentAllowanceRepository,
  AuthorizationRecords,
  Clock,
  PassRepository,
  PrototypeFileStore,
  PrototypeRepository,
  PrototypeVersionRepository,
  PublishingTicketRepository,
  SessionRepository,
  Stopwatch,
} from "./ports/driven.ts";
import type { Sweep } from "./ports/driving.ts";
import { within } from "./within.ts";

// Says yes while both do, and no ever after one said no or could not
// answer, whatever they would then say.
function sticky(
  soon: () => boolean,
  held: () => Promise<boolean>,
): () => Promise<boolean> {
  let may = true;
  return async () => {
    if (!may) return false;
    // No, unless this very answer comes and is yes.
    may = false;
    may = soon() && (await held());
    return may;
  };
}

export function sweep(deps: {
  readonly prototypes: Pick<PrototypeRepository, "sweep">;
  readonly files: Pick<PrototypeFileStore, "removeAll" | "remove">;
  readonly versions: Pick<PrototypeVersionRepository, "sweep">;
  readonly sessions: Pick<SessionRepository, "deleteDead">;
  readonly passes: Pick<PassRepository, "deleteIssuedBy">;
  readonly authorization: AuthorizationRecords;
  readonly publishingTickets: Pick<PublishingTicketRepository, "deleteExpired">;
  readonly accessProposals: Pick<AccessProposalRepository, "deleteExpired">;
  readonly agentAllowances: Pick<AgentAllowanceRepository, "deleteOver">;
  readonly clock: Clock;
  readonly stopwatch: Stopwatch;
}): Sweep {
  return {
    async execute() {
      const now = deps.clock.now();
      // A session that is over, a pass, a ticket or a proposal that expired
      // and what the authorization server stored for a time that is over are
      // refused when they come back, and most never do: only this removes
      // them, with the address that a proposal has of someone.
      await deps.sessions.deleteDead(deadSince(now));
      await deps.passes.deleteIssuedBy(expiredSince(now));
      await deps.publishingTickets.deleteExpired();
      await deps.accessProposals.deleteExpired();
      await deps.authorization.deleteExpired();
      // Of an agent that never calls again, only this removes what it spent.
      await deps.agentAllowances.deleteOver();
      const since = sweptSince(now);
      const deleted = await deps.prototypes.sweep(since, (id) =>
        deps.files.removeAll(id),
      );
      const loose = await deps.versions.sweep(
        {
          claimedBy: since,
          sendTime: LIMITS.removalSendTime,
          removalTime: LIMITS.removalTime,
        },
        async () => {
          const soon = within(deps.stopwatch, LIMITS.removalSendTime);
          return (id, hashes, held) =>
            deps.files.remove(id, hashes, sticky(soon, held));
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
