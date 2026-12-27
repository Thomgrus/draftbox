import type { IncomingMessage, ServerResponse } from "node:http";
import type { Http2ServerRequest, Http2ServerResponse } from "node:http2";
import { type Context, Hono } from "hono";
import {
  AUTHORIZATION,
  AUTHORIZATION_METADATA,
  AUTHORIZATION_RESUMED,
  TOKEN,
} from "./authorization-addresses.ts";
import { type Routed, telling } from "./routed.ts";
import { applicationHeaders } from "./secure-headers.ts";

// What Node made of a request, and what it gives to answer it. A request
// has one when a server of Node took it, and the authorization server
// answers nowhere else: it reads the one and writes on the other by
// itself.
export type Exchange = {
  readonly incoming: IncomingMessage | Http2ServerRequest;
  readonly outgoing: ServerResponse | Http2ServerResponse;
};

type Env = { Bindings: Partial<Exchange> };

// The exchange a request came with, if it came with one, of what a router
// of Hono was handed with the request.
export function exchangeOf(env: Partial<Exchange>): Exchange | undefined {
  const { incoming, outgoing } = env;
  return incoming === undefined || outgoing === undefined
    ? undefined
    : { incoming, outgoing };
}

// The addresses of the authorization server, as a function from a request
// to its response: each is handed to the server with its exchange. The
// response then stands for an answer already given, and whatever sends
// responses is to send nothing more.
export function authorizationEndpoints(deps: {
  // Answers on the exchange by itself.
  readonly authorizationServer: {
    readonly answer: (exchange: Exchange) => Promise<void>;
  };
  // Told each error that a request ends on without an answer of its own.
  readonly report: (error: unknown) => void;
  readonly routed?: Routed | undefined;
}): (request: Request, exchange?: Exchange) => Promise<Response> {
  const app = new Hono<Env>();
  app.use(telling(deps.routed));
  const headers = applicationHeaders();
  app.use(headers);
  app.onError((error, c) => {
    deps.report(error);
    return c.body(null, 500);
  });
  app.notFound((c) => c.body(null, 404));

  async function handed(c: Context<Env>) {
    const exchange = exchangeOf(c.env);
    // Nothing answers a request that no server of Node took.
    if (exchange === undefined) return c.body(null, 501);
    // Said on the exchange too, where the server answers by itself.
    await headers(c, async () => {});
    for (const [name, value] of c.res.headers) {
      exchange.outgoing.setHeader(name, value);
    }
    await deps.authorizationServer.answer(exchange);
    return c.body(null);
  }

  app.get(AUTHORIZATION_METADATA, handed);
  app.get(AUTHORIZATION, handed);
  app.get(AUTHORIZATION_RESUMED, handed);
  app.post(TOKEN, handed);

  return async (request, exchange) => app.fetch(request, exchange ?? {});
}
