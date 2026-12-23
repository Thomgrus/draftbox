import type { Email } from "../domain/email.ts";
import { isLive, type SessionId, staleSince } from "../domain/session.ts";
import type {
  Clock,
  PrototypeSessionRepository,
  SessionRepository,
  SessionTokens,
} from "./ports/driven.ts";
import type {
  ResolvePrototypeSession,
  ResolveSession,
} from "./ports/driving.ts";

type Deps = {
  readonly sessions: Pick<SessionRepository, "find" | "noteSeen" | "delete">;
  readonly tokens: Pick<SessionTokens, "idOf">;
  readonly clock: Clock;
};

// Who holds the session, seen now, or undefined when there is none or when
// it is over.
async function seen(deps: Deps, id: SessionId): Promise<Email | undefined> {
  const session = await deps.sessions.find(id);
  if (session === undefined) return undefined;
  const now = deps.clock.now();
  if (!isLive(session, now)) {
    await deps.sessions.delete(id);
    return undefined;
  }
  const stale = staleSince(now);
  // Asking storage only when it would write spares most requests a round
  // trip.
  if (session.lastSeenAt <= stale) {
    await deps.sessions.noteSeen(id, now, stale);
  }
  return session.email;
}

export function resolveSession(deps: Deps): ResolveSession {
  return {
    execute: ({ token }) => seen(deps, deps.tokens.idOf(token)),
  };
}

export function resolvePrototypeSession(
  deps: Deps & {
    readonly prototypeSessions: Pick<PrototypeSessionRepository, "find">;
  },
): ResolvePrototypeSession {
  return {
    async execute({ token, prototypeId }) {
      const held = await deps.prototypeSessions.find(deps.tokens.idOf(token));
      if (held?.prototypeId !== prototypeId) return undefined;
      return seen(deps, held.sessionId);
    },
  };
}
