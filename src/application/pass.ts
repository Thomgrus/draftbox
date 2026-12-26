import { expiredSince, isFresh } from "../domain/pass.ts";
import { canViewPrototype } from "./can-view-prototype.ts";
import type {
  PassRepository,
  PassTickets,
  PassVerifiers,
  PrototypeRepository,
  PrototypeSessionRepository,
  PrototypeSessionTokens,
  SessionTokens,
  SpaceAccessRepository,
} from "./ports/driven.ts";
import type { BeginPass, IssuePass, RedeemPass } from "./ports/driving.ts";
import { type SessionDeps, seen } from "./resolve-session.ts";

export function beginPass(deps: {
  readonly verifiers: PassVerifiers;
}): BeginPass {
  return {
    execute() {
      const verifier = deps.verifiers.draw();
      return { verifier, challenge: deps.verifiers.challengeOf(verifier) };
    },
  };
}

export function issuePass(
  deps: SessionDeps & {
    readonly tokens: Pick<SessionTokens, "idOf">;
    readonly passes: Pick<PassRepository, "insert" | "deleteIssuedBy">;
    readonly tickets: PassTickets;
  },
): IssuePass {
  return {
    async execute({ token, prototypeId, challenge }) {
      const sessionId = deps.tokens.idOf(token);
      if ((await seen(deps, sessionId)) === undefined) return undefined;
      const now = deps.clock.now();
      // A pass that is never brought back is only found out here.
      await deps.passes.deleteIssuedBy(expiredSince(now));
      const ticket = deps.tickets.draw();
      const issued = await deps.passes.insert(deps.tickets.idOf(ticket), {
        sessionId,
        prototypeId,
        challenge,
        issuedAt: now,
      });
      return issued.ok ? ticket : undefined;
    },
  };
}

const REFUSED = { ok: false, error: "pass-refused" } as const;

export function redeemPass(
  deps: SessionDeps & {
    readonly passes: Pick<PassRepository, "take">;
    readonly tickets: Pick<PassTickets, "idOf">;
    readonly verifiers: Pick<PassVerifiers, "challengeOf">;
    readonly prototypes: Pick<PrototypeRepository, "findById">;
    readonly access: Pick<SpaceAccessRepository, "find">;
    readonly prototypeSessions: Pick<PrototypeSessionRepository, "insert">;
    readonly prototypeTokens: PrototypeSessionTokens;
  },
): RedeemPass {
  const mayView = canViewPrototype(deps);
  return {
    async execute({ ticket, prototypeId, left }) {
      const pass = await deps.passes.take(deps.tickets.idOf(ticket));
      if (
        pass === undefined ||
        pass.prototypeId !== prototypeId ||
        !isFresh(pass, deps.clock.now())
      ) {
        return REFUSED;
      }
      const kept = left(pass.challenge);
      if (
        kept === undefined ||
        deps.verifiers.challengeOf(kept.verifier) !== pass.challenge
      ) {
        return REFUSED;
      }
      const viewer = await seen(deps, pass.sessionId);
      if (viewer === undefined) return REFUSED;
      if (!(await mayView.execute({ viewer, prototypeId }))) {
        return { ok: false, error: "prototype-not-found" };
      }
      const token = deps.prototypeTokens.draw();
      const opened = await deps.prototypeSessions.insert(
        deps.prototypeTokens.idOf(token),
        { sessionId: pass.sessionId, prototypeId },
      );
      if (opened.ok) return { ok: true, value: { token, left: kept } };
      // Deleted since the viewer was known to see it, or the session ended.
      return opened.error === "prototype-not-found"
        ? { ok: false, error: opened.error }
        : REFUSED;
    },
  };
}
