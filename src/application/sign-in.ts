import { closeSession } from "./close-session.ts";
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
  const open = openSession(deps);
  const close = closeSession(deps);
  return {
    async execute({ returned, transaction, presented }) {
      const proven = await deps.identity.finish(returned, transaction);
      if (!proven.ok) return proven;
      if (presented !== undefined) await close.execute({ token: presented });
      const token = await open.execute({ email: proven.value });
      return { ok: true, value: token };
    },
  };
}
