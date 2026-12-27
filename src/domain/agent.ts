import type { Brand } from "./brand.ts";
import type { Email } from "./email.ts";
import { LIMITS } from "./limits.ts";
import type { Result } from "./result.ts";
import { isPlainText } from "./text.ts";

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

// What a client calls itself, when that can be shown to the person it
// asks as it is: a name, and no more. Nothing vouches for it.
export type ClientName = Brand<string, "ClientName">;

// Characters that show nothing by themselves and change how others show:
// marks of direction, words hidden in tags. Not the two joiners, which
// Persian, the scripts of India and many emoji are spelled with.
const FORMATTING = /(?![\u200c\u200d])\p{Cf}/u;

// A letter, a digit, a sign or an emoji, but none of those that Unicode
// has shown as nothing, or as the blank of braille.
const VISIBLE =
  /(?![\p{Default_Ignorable_Code_Point}\u2800])[\p{L}\p{N}\p{P}\p{S}]/u;

function isClientName(input: string): input is ClientName {
  return (
    input.length <= LIMITS.clientNameLength &&
    isPlainText(input) &&
    !FORMATTING.test(input) &&
    VISIBLE.test(input)
  );
}

// The name a client gives itself, or undefined when it gives none that
// can be shown.
export function clientNameOf(
  input: string | undefined,
): ClientName | undefined {
  const name = input?.trim() ?? "";
  return isClientName(name) ? name : undefined;
}

// What a person can let an agent do for them. None includes another.
export const AGENT_SCOPES = ["read", "publish", "delete"] as const;
export type AgentScope = (typeof AGENT_SCOPES)[number];

// What the consent that connects an agent gives. Deleting is not among
// them: it takes a consent of its own, about deleting alone.
export const CONNECTING_SCOPES = [
  "read",
  "publish",
] as const satisfies readonly AgentScope[];
export type ConnectingScope = (typeof CONNECTING_SCOPES)[number];

// Of the scopes a client asks for, as OAuth spells them in one string,
// those that the consent that connects an agent gives, each once. What the
// client asks beyond them, a scope that takes another consent or one that
// is unknown, is left out. One that names none asks for the least there is.
export function connecting(
  asked: string = "read" satisfies ConnectingScope,
): readonly ConnectingScope[] {
  const names = new Set(asked.split(" "));
  return CONNECTING_SCOPES.filter((scope) => names.has(scope));
}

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
