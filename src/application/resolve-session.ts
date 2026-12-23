import type { Email } from "../domain/email.ts";
import { isLive, type SessionId, staleSince } from "../domain/session.ts";
import type {
  Clock,
  PrototypeSessionRepository,
  PrototypeSessionTokens,
  SessionRepository,
  SessionTokens,
} from "./ports/driven.ts";
import type {
  ResolvePrototypeSession,
  ResolveSession,
} from "./ports/driving.ts";

export type SessionDeps = {
  readonly sessions: Pick<SessionRepository, "find" | "noteSeen" | "delete">;
  readonly clock: Clock;
};

// Who holds the session, seen now, or undefined when there is none or when
// it is over.
export async function seen(
  deps: SessionDeps,
  id: SessionId,
): Promise<Email | undefined> {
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

export function resolveSession(
  deps: SessionDeps & { readonly tokens: Pick<SessionTokens, "idOf"> },
): ResolveSession {
  return {
    execute: ({ token }) => seen(deps, deps.tokens.idOf(token)),
  };
}

export function resolvePrototypeSession(
  deps: SessionDeps & {
    readonly prototypeSessions: Pick<PrototypeSessionRepository, "find">;
    readonly prototypeTokens: Pick<PrototypeSessionTokens, "idOf">;
  },
): ResolvePrototypeSession {
  return {
    async execute({ token, prototypeId }) {
      const id = deps.prototypeTokens.idOf(token);
      const held = await deps.prototypeSessions.find(id);
      if (held?.prototypeId !== prototypeId) return undefined;
      // Viewing a prototype is using the session: someone who views one
      // all day is not signed out of the application meanwhile.
      return seen(deps, held.sessionId);
    },
  };
}
