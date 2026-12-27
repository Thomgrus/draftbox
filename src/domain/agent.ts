import type { Brand } from "./brand.ts";
import type { Email } from "./email.ts";
import { LIMITS } from "./limits.ts";
import type { Result } from "./result.ts";

// What an authorization server knows a client by: printable ASCII, as
// OAuth has it (RFC 6749, appendix A.1).
export type ClientId = Brand<string, "ClientId">;

const CLIENT_ID_FORMAT = /^[\x20-\x7e]+$/;

function isClientId(input: string): input is ClientId {
  return input.length <= LIMITS.clientIdLength && CLIENT_ID_FORMAT.test(input);
}

export function parseClientId(
  input: string,
): Result<ClientId, "invalid-client-id"> {
  return isClientId(input)
    ? { ok: true, value: input }
    : { ok: false, error: "invalid-client-id" };
}

// What a person can let an agent do for them. None includes another.
export type AgentScope = "read" | "publish" | "delete";

// A program that acts for a person, through a client, with the scopes that
// person gave it. It is no actor: nothing takes it before allowed has
// looked for the scope of what it is about to do.
export type Agent = {
  readonly person: Email;
  readonly client: ClientId;
  readonly scopes: ReadonlySet<AgentScope>;
};

// An agent that is known to hold a scope.
export type Allowed<Scope extends AgentScope> = Brand<Agent, Scope>;

function holds<Scope extends AgentScope>(
  agent: Agent,
  scope: Scope,
): agent is Allowed<Scope> {
  return agent.scopes.has(scope);
}

// The only way from an agent to an actor. It tells nothing of what the
// person may do, which each use case finds out when it runs.
export function allowed<Scope extends AgentScope>(
  agent: Agent,
  scope: Scope,
): Result<Allowed<Scope>, "scope-missing"> {
  return holds(agent, scope)
    ? { ok: true, value: agent }
    : { ok: false, error: "scope-missing" };
}

// Who runs a use case that agents may run with a scope: a person, or an
// agent that holds that scope. A use case that takes an Email for its actor
// is for people alone.
export type Actor<Scope extends AgentScope> = Email | Allowed<Scope>;

// The person whose rights decide what the actor may do, as an agent has
// those of the person it acts for and none of its own, and the client an
// agent acts through, which a person has none of.
export function acting(actor: Actor<AgentScope>): {
  readonly person: Email;
  readonly client: ClientId | undefined;
} {
  return typeof actor === "string"
    ? { person: actor, client: undefined }
    : { person: actor.person, client: actor.client };
}
