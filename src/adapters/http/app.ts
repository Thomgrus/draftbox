import type {
  BeginPass,
  RedeemPass,
  ResolvePrototypeSession,
  ServePrototypeFile,
} from "../../application/ports/driving.ts";
import { httpApi } from "./api.ts";
import { signInPages } from "./sign-in.ts";
import { prototypeSite } from "./site.ts";

// Everything the application answers over HTTP, as a function from a request
// to its response: the JSON API and signing in at the host of origin, and
// each prototype's site at its subdomain of the prototypes domain. That host
// is expected to be neither the prototypes domain nor under it.
export function httpApp(
  deps: Parameters<typeof httpApi>[0] &
    Parameters<typeof signInPages>[0] & {
      readonly servePrototypeFile: ServePrototypeFile;
      readonly resolvePrototypeSession: ResolvePrototypeSession;
      readonly beginPass: BeginPass;
      readonly redeemPass: RedeemPass;
      readonly prototypesDomain: string;
    },
): (request: Request) => Promise<Response> {
  const host = new URL(deps.origin).hostname;
  const api = httpApi(deps);
  const signIn = signInPages(deps);
  const site = prototypeSite({ ...deps, domain: deps.prototypesDomain });
  return (request) => {
    const { hostname, pathname } = new URL(request.url);
    if (hostname !== host) return site(request);
    return pathname.startsWith("/api/") ? api(request) : signIn(request);
  };
}
