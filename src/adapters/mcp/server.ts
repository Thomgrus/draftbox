import {
  type AuthInfo,
  bearerAuthChallengeResponse,
  createMcpHandler,
  OAuthError,
  OAuthErrorCode,
  type OAuthProtectedResourceMetadata,
  verifyBearerToken,
} from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  AGENT_SCOPES,
  type Agent,
  CONNECTING_SCOPES,
  parseClientId,
  parseGrantId,
} from "../../domain/agent.ts";
import { parseEmail } from "../../domain/email.ts";
import { LIMITS } from "../../domain/limits.ts";
import { type ToolDeps, toolsFor } from "./tools.ts";

// What an access token was given for, as the authorization server says it.
type GivenToken = {
  readonly person: string;
  readonly client: string;
  readonly grant: string;
  readonly scopes: readonly string[];
  readonly audience: string;
  // In seconds since the epoch.
  readonly expiresAt: number;
};

// What the library has no field for, of who a token acts for.
const Extra = z.object({ person: z.string(), grant: z.string() });

const refused = (why: string) =>
  new OAuthError(OAuthErrorCode.InvalidToken, why);

// The agent that a token which was verified makes of who shows it.
function agentOf({ clientId, scopes, extra }: AuthInfo): Agent {
  const more = Extra.parse(extra);
  const person = parseEmail(more.person);
  const client = parseClientId(clientId);
  const grant = parseGrantId(more.grant);
  if (!person.ok || !client.ok || !grant.ok) {
    throw refused("The token acts for nobody known here");
  }
  return {
    person: person.value,
    client: client.value,
    grant: grant.value,
    scopes: new Set(AGENT_SCOPES.filter((scope) => scopes.includes(scope))),
  };
}

// The application as agents call it: a server of the Model Context
// Protocol that is a resource of OAuth. Nothing is kept from one request
// to the next, so that any instance answers any of them, and each request
// proves by itself, with the token in its Authorization header and with
// nothing else it carries, who it acts for.
export function agentServer(
  deps: ToolDeps & {
    // The address of the resource, which its tokens are given for.
    readonly resource: string;
    // Where what metadata says is told.
    readonly metadataUrl: string;
    // The authorization server, by the name it gives itself.
    readonly issuer: string;
    readonly given: (token: string) => Promise<GivenToken | undefined>;
  },
): {
  readonly metadata: OAuthProtectedResourceMetadata;
  // Rejects when it cannot tell whether a token stands.
  readonly answer: (request: Request) => Promise<Response>;
} {
  const { resource, metadataUrl } = deps;

  async function verified(request: Request) {
    const auth = await verifyBearerToken(request.headers.get("authorization"), {
      expectedResource: new URL(resource),
      resourceMetadataUrl: metadataUrl,
      verifier: {
        async verifyAccessToken(token) {
          const given = await deps.given(token);
          if (given === undefined) {
            throw refused("The token is unknown, over or revoked");
          }
          const { person, client, grant, scopes, audience, expiresAt } = given;
          return {
            token,
            clientId: client,
            scopes: [...scopes],
            expiresAt,
            resource: new URL(audience),
            extra: { person, grant },
          };
        },
      },
    });
    return { auth, agent: agentOf(auth) };
  }

  return {
    metadata: {
      resource,
      authorization_servers: [deps.issuer],
      // What a client asks for unless the answer that refused it says
      // otherwise: not deleting, which takes a consent of its own.
      scopes_supported: [...CONNECTING_SCOPES],
      bearer_methods_supported: ["header"],
      resource_name: "draftbox",
    },

    async answer(request) {
      // No page is a client of this server, this application's included:
      // whatever a browser sends for one is refused.
      if (request.headers.has("origin")) {
        return new Response(null, { status: 403 });
      }
      try {
        const { auth, agent } = await verified(request);
        const caught: Error[] = [];
        const handler = createMcpHandler(() => toolsFor(agent, deps), {
          maxRequestBodySize: LIMITS.agentCallSize,
          onerror: (error) => caught.push(error),
        });
        const answer = await handler.fetch(request, { authInfo: auth });
        // The library tells of each request it refuses too, which is the
        // fault of the client. It tells nothing of an answer of a tool that
        // is not what the tool says it gives, which only the client learns.
        if (answer.status === 500) {
          for (const error of caught) deps.report(error);
        }
        return answer;
      } catch (error) {
        if (!(error instanceof OAuthError)) throw error;
        return bearerAuthChallengeResponse(error, {
          requiredScopes: [...CONNECTING_SCOPES],
          resourceMetadataUrl: metadataUrl,
        });
      }
    },
  };
}
