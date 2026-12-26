import type { MiddlewareHandler } from "hono";
import { matchedRoutes } from "hono/route";
import { METHOD_NAME_ALL } from "hono/router";

// Told, of each request answered, the route that answered it as Hono spells
// it, with a name for each parameter: never the path asked for.
export type Routed = (route: string) => void;

// The first middleware of an application of Hono, that tells routed of
// each request once it is answered: the route of the first handler of its
// method that matched it, or else otherwise. Hono registers a middleware,
// and a handler of every method, under the method ALL: a request that
// only those match, as one no route answers, is told otherwise if given,
// and nothing if not.
export function telling(
  routed: Routed | undefined,
  otherwise?: string,
): MiddlewareHandler {
  return async (c, next) => {
    await next();
    const handler = matchedRoutes(c).find(
      ({ method }) => method !== METHOD_NAME_ALL,
    );
    const route = handler?.path ?? otherwise;
    if (route !== undefined) routed?.(route);
  };
}
