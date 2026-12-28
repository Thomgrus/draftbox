import type { Brand } from "./brand.ts";
import type { Email } from "./email.ts";
import { LIMITS } from "./limits.ts";
import type { Result } from "./result.ts";
import { isSeenText } from "./text.ts";

// What an authorization server knows a client by: the address of the
// document that describes it, spelled in the one way that a URL is. Many
// spellings lead to one document, and would each be another client that
// nobody could tell from the first.
export type ClientId = Brand<string, "ClientId">;

function isClientId(input: string): input is ClientId {
  if (input.length > LIMITS.clientIdLength) return false;
  const url = URL.parse(input);
  return (
    url !== null &&
    // Not its href, which keeps a question mark that nothing follows.
    input === `https://${url.host}${url.pathname}${url.search}`
  );
}

export function parseClientId(
  input: string,
): Result<ClientId, "invalid-client-id"> {
  return isClientId(input)
    ? { ok: true, value: input }
    : { ok: false, error: "invalid-client-id" };
}

// What the authorization server knows by a name of its own: what one
// approval of a person gave one client.
export type GrantId = Brand<string, "GrantId">;

function isGrantId(input: string): input is GrantId {
  return input !== "";
}

export function parseGrantId(
  input: string,
): Result<GrantId, "invalid-grant-id"> {
  return isGrantId(input)
    ? { ok: true, value: input }
    : { ok: false, error: "invalid-grant-id" };
}

// What a client calls itself, when that can be shown to the person it
// asks as it is: a name, and no more. Nothing vouches for it.
export type ClientName = Brand<string, "ClientName">;

// Characters that show nothing by themselves and change how others show:
// marks of direction, words hidden in tags. Not the two joiners, which
// Persian, the scripts of India and many emoji are spelled with.
const FORMATTING = /(?![\u200c\u200d])\p{Cf}/u;

function isClientName(input: string): input is ClientName {
  return (
    input.length <= LIMITS.clientNameLength &&
    isSeenText(input) &&
    !FORMATTING.test(input)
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
  // What it acts under, and nothing once that has ended.
  readonly grant: GrantId;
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
