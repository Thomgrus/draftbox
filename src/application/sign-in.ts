import { openSession } from "./open-session.ts";
import type {
  Clock,
  IdentityProvider,
  SecurityJournal,
  SessionRepository,
  SessionTokens,
} from "./ports/driven.ts";
import type { BeginSignIn, CompleteSignIn } from "./ports/driving.ts";

const REFUSED = { ok: false, error: "sign-in-refused" } as const;

export function beginSignIn(deps: {
  readonly identity: Pick<IdentityProvider, "begin">;
}): BeginSignIn {
  return { execute: ({ account }) => deps.identity.begin(account) };
}

export function completeSignIn(deps: {
  readonly identity: Pick<IdentityProvider, "finish">;
  readonly sessions: Pick<SessionRepository, "insert" | "delete">;
  readonly tokens: SessionTokens;
  readonly clock: Clock;
  readonly journal: SecurityJournal;
}): CompleteSignIn {
  return {
    async execute({ returned, transaction, presented }) {
      const proven =
        transaction === undefined
          ? REFUSED
          : await deps.identity.finish(returned, transaction);
      if (!proven.ok) {
        deps.journal.record({ kind: "sign-in-refused" });
        return proven;
      }
      if (presented !== undefined) {
        await deps.sessions.delete(deps.tokens.idOf(presented));
      }
      const token = await openSession(deps, proven.value);
      deps.journal.record({ kind: "signed-in" });
      return { ok: true, value: token };
    },
  };
}
