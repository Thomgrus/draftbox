import { deadSince, openSession as open } from "../domain/session.ts";
import type {
  Clock,
  SessionRepository,
  SessionTokens,
} from "./ports/driven.ts";
import type { OpenSession } from "./ports/driving.ts";

export function openSession(deps: {
  readonly sessions: Pick<SessionRepository, "insert" | "deleteDead">;
  readonly tokens: SessionTokens;
  readonly clock: Clock;
}): OpenSession {
  return {
    async execute({ email }) {
      const now = deps.clock.now();
      // A session that is over is only found out when its token comes back,
      // and most never do.
      await deps.sessions.deleteDead(deadSince(now));
      const token = deps.tokens.draw();
      await deps.sessions.insert(deps.tokens.idOf(token), open(email, now));
      return token;
    },
  };
}
