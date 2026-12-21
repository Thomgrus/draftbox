import { isLive, staleSince } from "../domain/session.ts";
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
      const stale = staleSince(now);
      // Asking storage only when it would write spares most requests a
      // round trip.
      if (session.lastSeenAt <= stale) {
        await deps.sessions.noteSeen(id, now, stale);
      }
      return session.email;
    },
  };
}
