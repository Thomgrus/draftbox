import { randomSessionTokens } from "../src/adapters/system/session-tokens.ts";
import { closeSession } from "../src/application/close-session.ts";
import { openSession } from "../src/application/open-session.ts";
import type {
  Clock,
  SessionRepository,
} from "../src/application/ports/driven.ts";
import { resolveSession } from "../src/application/resolve-session.ts";
import { parseEmail } from "../src/domain/email.ts";
import { unwrap } from "./unwrap.ts";

// Stands for signing in: opens a session as the application does, and gives
// the Cookie header of a browser that holds it.
export function signIn(sessions: SessionRepository, clock: Clock) {
  const deps = { sessions, clock, tokens: randomSessionTokens };
  const open = openSession(deps);
  return {
    resolveSession: resolveSession(deps),
    closeSession: closeSession(deps),
    async cookie(email: string) {
      const token = await open.execute({ email: unwrap(parseEmail(email)) });
      return `__Host-session=${token}`;
    },
  };
}
