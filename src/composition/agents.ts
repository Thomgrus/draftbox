import { authorizationServer } from "../adapters/authorization-server/server.ts";
import {
  AUTHORIZATION,
  AUTHORIZATION_METADATA,
  MCP,
  TOKEN,
} from "../adapters/http/authorization-addresses.ts";
import { applicationHeaderValues } from "../adapters/http/secure-headers.ts";
import { signedInWith } from "../adapters/http/session-cookie.ts";
import {
  AGENT_REQUEST_FAILED,
  agentRequestPath,
} from "../adapters/http/ui/routes.ts";
import { systemClock } from "../adapters/system/clock.ts";
import { randomSessionTokens } from "../adapters/system/session-tokens.ts";
import type { SessionRepository } from "../application/ports/driven.ts";
import { resolveSession } from "../application/resolve-session.ts";

type Server = Parameters<typeof authorizationServer>[0];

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
  // Told of what goes wrong while the server answers. Never throws.
  report: (error: unknown) => void,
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
    headers: await applicationHeaderValues(),
    ...kept.authorization,
    signedIn: (cookies) => signedInWith(cookies, session),
    report,
  });
}
