import { authorizationServer } from "../adapters/authorization-server/server.ts";
import {
  AUTHORIZATION,
  AUTHORIZATION_METADATA,
  MCP,
  MCP_METADATA,
  TOKEN,
} from "../adapters/http/authorization-addresses.ts";
import { originAt } from "../adapters/http/pass-addresses.ts";
import {
  PUBLISHER,
  TICKETED_VERSIONS,
} from "../adapters/http/publishing-addresses.ts";
import { signedInWith } from "../adapters/http/session-cookie.ts";
import {
  AGENT_REQUEST_FAILED,
  agentRequestPath,
  proposalPath,
  prototypeDeletionPath,
  prototypePath,
  prototypePublicPath,
  spaceDeletionPath,
  spacePath,
} from "../adapters/http/ui/routes.ts";
import { agentServer } from "../adapters/mcp/server.ts";
import { systemClock } from "../adapters/system/clock.ts";
import { randomSessionTokens } from "../adapters/system/session-tokens.ts";
import type {
  SecurityJournal,
  SessionRepository,
} from "../application/ports/driven.ts";
import { resolveSession } from "../application/resolve-session.ts";

type Server = Parameters<typeof authorizationServer>[0];
type Agents = Parameters<typeof agentServer>[0];

// What gives an agent its tokens, at the addresses of the application and
// on what it stores: the authorization server knows who is signed in by
// the sessions of the application, and by nothing of its own.
export async function agentAuthorization(
  // Where the application answers.
  origin: string,
  kept: {
    readonly store: { readonly sessions: SessionRepository };
    readonly authorization: Pick<Server, "storage" | "features">;
  },
  told: {
    // Told of what goes wrong while the server answers. Never throws.
    readonly report: (error: unknown) => void;
    readonly journal: SecurityJournal;
  },
) {
  const session = resolveSession({
    sessions: kept.store.sessions,
    clock: systemClock,
    tokens: randomSessionTokens,
  });
  return authorizationServer({
    origin,
    paths: {
      metadata: AUTHORIZATION_METADATA,
      authorization: AUTHORIZATION,
      token: TOKEN,
      asking: agentRequestPath,
      failed: AGENT_REQUEST_FAILED,
      resource: MCP,
    },
    ...kept.authorization,
    signedIn: (cookies) => signedInWith(cookies, session),
    ...told,
  });
}

// What agents call with those tokens: the use cases they may run, at the
// addresses of the application.
export function agentTools(
  config: {
    readonly origin: string;
    readonly prototypesDomain: string;
    readonly publicLinks: boolean;
  },
  deps: Omit<
    Agents,
    "resource" | "metadataUrl" | "issuer" | "addresses" | "publicLinks"
  >,
) {
  const { origin, prototypesDomain, publicLinks } = config;
  return agentServer({
    ...deps,
    resource: `${origin}${MCP}`,
    metadataUrl: `${origin}${MCP_METADATA}`,
    issuer: origin,
    publicLinks,
    addresses: {
      space: (slug) => `${origin}${spacePath(slug)}`,
      spaceDeletion: (slug) => `${origin}${spaceDeletionPath(slug)}`,
      prototype: (slug, id) => `${origin}${prototypePath(slug, id)}`,
      prototypeDeletion: (slug, id) =>
        `${origin}${prototypeDeletionPath(slug, id)}`,
      prototypePublic: (slug, id) =>
        `${origin}${prototypePublicPath(slug, id)}`,
      proposal: (number) => `${origin}${proposalPath(number)}`,
      site: (id) => `${originAt(origin, `${id}.${prototypesDomain}`)}/`,
      publisher: `${origin}${PUBLISHER}`,
      versions: `${origin}${TICKETED_VERSIONS}`,
    },
  });
}
