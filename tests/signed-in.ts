import {
  randomPrototypeSessionTokens,
  randomSessionTokens,
} from "../src/adapters/system/session-tokens.ts";
import { closeSession } from "../src/application/close-session.ts";
import { openSession } from "../src/application/open-session.ts";
import type {
  Clock,
  PrototypeSessionRepository,
  SessionRepository,
} from "../src/application/ports/driven.ts";
import {
  resolvePrototypeSession,
  resolveSession,
} from "../src/application/resolve-session.ts";
import { parseEmail } from "../src/domain/email.ts";
import type { PrototypeId } from "../src/domain/prototype.ts";
import { unwrap } from "./unwrap.ts";

// Stands for signing in: opens a session as the application does, and gives
// the Cookie header of a browser that holds it.
export function signIn(
  store: {
    readonly sessions: SessionRepository;
    readonly prototypeSessions: PrototypeSessionRepository;
  },
  clock: Clock,
) {
  const tokens = randomSessionTokens;
  const prototypeTokens = randomPrototypeSessionTokens;
  const deps = { ...store, clock, tokens, prototypeTokens };
  const open = (email: string) => openSession(deps, unwrap(parseEmail(email)));
  return {
    resolveSession: resolveSession(deps),
    resolvePrototypeSession: resolvePrototypeSession(deps),
    closeSession: closeSession(deps),
    async cookie(email: string) {
      return `__Host-session=${await open(email)}`;
    },
    // Stands for having come to the address of a prototype signed in: the
    // Cookie header of a browser that holds a prototype session there.
    async cookieAt(prototypeId: PrototypeId, email: string) {
      const token = prototypeTokens.draw();
      await store.prototypeSessions.insert(prototypeTokens.idOf(token), {
        sessionId: tokens.idOf(await open(email)),
        prototypeId,
      });
      return `__Host-prototype-session=${token}`;
    },
  };
}
