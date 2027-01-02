import type { Level, Logger } from "pino";
import type { SecurityJournal } from "../../application/ports/driven.ts";
import type { SecurityEvent } from "../../application/ports/security-event.ts";
import type { AccessTarget } from "../../domain/access.ts";
import type { ClientId } from "../../domain/agent.ts";
import type { SpaceSlug } from "../../domain/space.ts";

type Reached = { readonly space: SpaceSlug; readonly target: AccessTarget };

const reached = ({ space, target }: Reached) =>
  target.scope === "prototype"
    ? { space, prototype: target.prototypeId }
    : { space };

// Whose client it is. The rest of its address is the client's to choose, and
// could tell who it is for.
const hostOf = (client: ClientId) => new URL(client).host;

// How an event is written. Its name is the one that the OWASP Logging
// Vocabulary has for it, which tools that watch logs know, and what it is
// about has fields of its own. A refusal is a warning: one is a mistake,
// many are an attack.
function written(event: SecurityEvent): {
  readonly level: Extract<Level, "info" | "warn">;
  readonly message: string;
  readonly fields: {
    readonly event: string;
    readonly [field: string]: unknown;
  };
} {
  switch (event.kind) {
    case "signed-in":
      return {
        level: "info",
        message: "someone signed in",
        fields: { event: "authn_login_success" },
      };
    case "sign-in-refused":
      return {
        level: "warn",
        message: "a sign-in was refused",
        fields: { event: "authn_login_fail" },
      };
    case "founding-refused":
      return {
        level: "warn",
        message: "founding a space was refused",
        fields: {
          event: "authz_fail",
          ...(event.client !== undefined && { client: hostOf(event.client) }),
        },
      };
    case "access-refused":
      return {
        level: "warn",
        message: "access was refused",
        fields: { event: "authz_fail", ...reached(event) },
      };
    case "access-granted":
      return {
        level: "info",
        message: "access was given",
        fields: { event: "authz_change", change: "granted", ...reached(event) },
      };
    case "access-revoked":
      return {
        level: "info",
        message: "access was taken back",
        fields: { event: "authz_change", change: "revoked", ...reached(event) },
      };
    case "made-public":
    case "made-private":
      return {
        level: "info",
        message:
          event.kind === "made-public"
            ? "a prototype was made public"
            : "a prototype was made private",
        fields: {
          event: "authz_change",
          change: event.kind,
          space: event.space,
          prototype: event.prototypeId,
        },
      };
    case "agent-allowed":
      return {
        level: "info",
        message: "an agent was allowed",
        fields: {
          event: "authn_token_created",
          client: hostOf(event.client),
          scopes: event.scopes.join(" "),
        },
      };
    case "agent-revoked":
      return {
        level: "info",
        message: "an agent was revoked",
        fields: { event: "authn_token_revoked", client: hostOf(event.client) },
      };
    case "agent-founded":
      return {
        level: "info",
        message: "an agent founded a space",
        fields: {
          event: "authz_change",
          change: "founded",
          client: hostOf(event.client),
          space: event.space,
        },
      };
    case "access-proposed":
      return {
        level: "info",
        message: "an agent proposed to give access",
        fields: {
          event: "authz_change",
          change: "proposed",
          client: hostOf(event.client),
          space: event.space,
          prototype: event.prototypeId,
        },
      };
    case "agent-token-reused":
      return {
        level: "warn",
        message: "a token came back once used, and its grant is over",
        fields: { event: "authn_token_reuse", client: hostOf(event.client) },
      };
  }
}

// Writes each security event as a record of log.
export function securityJournal(log: Logger): SecurityJournal {
  return {
    record(event) {
      const { level, message, fields } = written(event);
      log[level](fields, message);
    },
  };
}
