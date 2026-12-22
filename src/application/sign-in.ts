import { openSession } from "./open-session.ts";
import type {
  Clock,
  IdentityProvider,
  SessionRepository,
  SessionTokens,
} from "./ports/driven.ts";
import type { BeginSignIn, CompleteSignIn } from "./ports/driving.ts";

export function beginSignIn(deps: {
  readonly identity: Pick<IdentityProvider, "begin">;
}): BeginSignIn {
  return { execute: () => deps.identity.begin() };
}

export function completeSignIn(deps: {
  readonly identity: Pick<IdentityProvider, "finish">;
  readonly sessions: Pick<
    SessionRepository,
    "insert" | "delete" | "deleteDead"
  >;
  readonly tokens: SessionTokens;
  readonly clock: Clock;
}): CompleteSignIn {
  return {
    async execute({ returned, transaction, presented }) {
      const proven = await deps.identity.finish(returned, transaction);
      if (!proven.ok) return proven;
      if (presented !== undefined) {
        await deps.sessions.delete(deps.tokens.idOf(presented));
      }
      return { ok: true, value: await openSession(deps, proven.value) };
    },
  };
}
