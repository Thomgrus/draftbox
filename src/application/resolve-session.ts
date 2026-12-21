import { isLive, isWorthNoting } from "../domain/session.ts";
import type {
  Clock,
  SessionRepository,
  SessionTokens,
} from "./ports/driven.ts";
import type { ResolveSession } from "./ports/driving.ts";

export function resolveSession(deps: {
  readonly sessions: Pick<SessionRepository, "find" | "noteSeen" | "delete">;
  readonly tokens: Pick<SessionTokens, "idOf">;
  readonly clock: Clock;
}): ResolveSession {
  return {
    async execute({ token }) {
      const id = deps.tokens.idOf(token);
      const session = await deps.sessions.find(id);
      if (session === undefined) return undefined;
      const now = deps.clock.now();
      if (!isLive(session, now)) {
        await deps.sessions.delete(id);
        return undefined;
      }
      if (isWorthNoting(session, now)) await deps.sessions.noteSeen(id, now);
      return session.email;
    },
  };
}
