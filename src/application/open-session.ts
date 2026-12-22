import type { Email } from "../domain/email.ts";
import {
  deadSince,
  openSession as open,
  type SessionToken,
} from "../domain/session.ts";
import type {
  Clock,
  SessionRepository,
  SessionTokens,
} from "./ports/driven.ts";

// Opens a session for someone whose e-mail address was just proven, and
// gives the token their browser will show from now on.
export async function openSession(
  deps: {
    readonly sessions: Pick<SessionRepository, "insert" | "deleteDead">;
    readonly tokens: SessionTokens;
    readonly clock: Clock;
  },
  email: Email,
): Promise<SessionToken> {
  const now = deps.clock.now();
  // A session that is over is only found out when its token comes back,
  // and most never do.
  await deps.sessions.deleteDead(deadSince(now));
  const token = deps.tokens.draw();
  await deps.sessions.insert(deps.tokens.idOf(token), open(email, now));
  return token;
}
