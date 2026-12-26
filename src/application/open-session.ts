import type { Email } from "../domain/email.ts";
import { openSession as open, type SessionToken } from "../domain/session.ts";
import type {
  Clock,
  SessionRepository,
  SessionTokens,
} from "./ports/driven.ts";

// Opens a session for someone whose e-mail address was just proven, and
// gives the token their browser will show from now on.
export async function openSession(
  deps: {
    readonly sessions: Pick<SessionRepository, "insert">;
    readonly tokens: SessionTokens;
    readonly clock: Clock;
  },
  email: Email,
): Promise<SessionToken> {
  const now = deps.clock.now();
  const token = deps.tokens.draw();
  await deps.sessions.insert(deps.tokens.idOf(token), open(email, now));
  return token;
}
