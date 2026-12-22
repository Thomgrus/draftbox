import type { ServePrototypeFile } from "../../application/ports/driving.ts";
import { httpApi } from "./api.ts";
import { prototypeSite } from "./site.ts";

// Everything the application answers over HTTP, as a function from a request
// to its response: the JSON API at the host of origin, and each prototype's
// site at its subdomain of the prototypes domain. That host is expected to
// be neither the prototypes domain nor under it.
export function httpApp(
  deps: Parameters<typeof httpApi>[0] & {
    readonly servePrototypeFile: ServePrototypeFile;
    readonly prototypesDomain: string;
  },
): (request: Request) => Promise<Response> {
  const host = new URL(deps.origin).hostname;
  const api = httpApi(deps);
  const site = prototypeSite({ ...deps, domain: deps.prototypesDomain });
  return (request) =>
    new URL(request.url).hostname === host ? api(request) : site(request);
}
