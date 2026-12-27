import { Hono } from "hono";
import { MCP, MCP_METADATA } from "./authorization-addresses.ts";
import { type Routed, telling } from "./routed.ts";
import { applicationHeaders } from "./secure-headers.ts";

// Where agents call the application, and where a client reads what it needs
// to connect one, as a function from a request to its response.
export function agentEndpoints(deps: {
  readonly agents: {
    readonly metadata: object;
    readonly answer: (request: Request) => Promise<Response>;
  };
  // Told each error that a request ends on without an answer of its own.
  readonly report: (error: unknown) => void;
  readonly routed?: Routed | undefined;
}): (request: Request) => Promise<Response> {
  const app = new Hono();
  app.use(telling(deps.routed));
  app.use(applicationHeaders());
  app.onError((error, c) => {
    deps.report(error);
    return c.body(null, 500);
  });
  app.notFound((c) => c.body(null, 404));

  app.get(MCP_METADATA, (c) => c.json(deps.agents.metadata));
  app.post(MCP, async (c) => {
    const answer = await deps.agents.answer(c.req.raw);
    // What an agent reads is for it alone, and is asked again each time.
    answer.headers.set("cache-control", "no-store");
    return answer;
  });
  // Where earlier versions of the protocol listen and end a session: a
  // client that is told so goes on without.
  app.on(["GET", "DELETE"], MCP, (c) => c.body(null, 405, { allow: "POST" }));

  return async (request) => app.fetch(request);
}
