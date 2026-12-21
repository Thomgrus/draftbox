import type { SessionRepository, SessionTokens } from "./ports/driven.ts";
import type { CloseSession } from "./ports/driving.ts";

export function closeSession(deps: {
  readonly sessions: Pick<SessionRepository, "delete">;
  readonly tokens: Pick<SessionTokens, "idOf">;
}): CloseSession {
  return {
    async execute({ token }) {
      await deps.sessions.delete(deps.tokens.idOf(token));
    },
  };
}
