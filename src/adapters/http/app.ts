import type {
  BeginPass,
  RedeemPass,
  ResolvePrototypeSession,
} from "../../application/ports/driving.ts";
import type { ServePrototypeFile } from "../../application/ports/visiting.ts";
import { agentEndpoints } from "./agents.ts";
import { httpApi } from "./api.ts";
import { authorizationEndpoints, type Exchange } from "./authorization.ts";
import {
  isAgentAddress,
  isAuthorizationAddress,
} from "./authorization-addresses.ts";
import { PROBE_PATHS, probes } from "./probes.ts";
import { publishingEndpoints } from "./publishing.ts";
import { isPublishingAddress } from "./publishing-addresses.ts";
import { SIGN_IN_PATHS, signInPages } from "./sign-in.ts";
import { prototypeSite } from "./site.ts";
import { pages } from "./ui/pages.tsx";

// Everything the application answers over HTTP, as a function from a request
// to its response: the JSON API, signing in and the pages at the host of
// origin, each prototype's site at its subdomain of the prototypes domain,
// and the probes of an orchestrator at any host but those subdomains. The
// host of origin is expected to be neither the prototypes domain nor under
// it. The authorization server answers at the host of origin too, on the
// exchange of a request that a server of Node took, and so do what agents
// call and what publishes a folder for them.
export function httpApp(
  deps: Parameters<typeof httpApi>[0] &
    Parameters<typeof signInPages>[0] &
    Parameters<typeof pages>[0] &
    Parameters<typeof authorizationEndpoints>[0] &
    Parameters<typeof agentEndpoints>[0] &
    Parameters<typeof publishingEndpoints>[0] &
    Parameters<typeof probes>[0] & {
      readonly servePrototypeFile: ServePrototypeFile;
      readonly resolvePrototypeSession: ResolvePrototypeSession;
      readonly beginPass: BeginPass;
      readonly redeemPass: RedeemPass;
      readonly prototypesDomain: string;
    },
): (request: Request, exchange?: Exchange) => Promise<Response> {
  const host = new URL(deps.origin).hostname;
  const api = httpApi(deps);
  const signIn = signInPages(deps);
  const ui = pages(deps);
  const authorization = authorizationEndpoints(deps);
  const agents = agentEndpoints(deps);
  const publishing = publishingEndpoints(deps);
  const site = prototypeSite({ ...deps, domain: deps.prototypesDomain });
  const probe = probes(deps);
  const prototypes = `.${deps.prototypesDomain}`;
  return (request, exchange) => {
    const { hostname, pathname } = new URL(request.url);
    // An orchestrator asks at the address of the instance, by no name of
    // the application. A prototype's site keeps every path for its files.
    if (PROBE_PATHS.includes(pathname) && !hostname.endsWith(prototypes)) {
      return probe(request);
    }
    if (hostname !== host) return site(request);
    if (pathname.startsWith("/api/")) return api(request);
    if (isAuthorizationAddress(pathname)) {
      return authorization(request, exchange);
    }
    if (isAgentAddress(pathname)) return agents(request);
    if (isPublishingAddress(pathname)) return publishing(request);
    return SIGN_IN_PATHS.includes(pathname)
      ? signIn(request)
      : ui(request, exchange);
  };
}
