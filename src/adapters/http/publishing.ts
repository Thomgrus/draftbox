import { Hono } from "hono";
import { bearerAuth } from "hono/bearer-auth";
import { HTTPException } from "hono/http-exception";
import type {
  ResolvePublishingTicket,
  SpendAllowance,
} from "../../application/ports/driving.ts";
import { parsePublishingTicket } from "../../domain/publishing-ticket.ts";
import { problem } from "./json-answers.ts";
import {
  PUBLISHER,
  PUBLISHER_FILE,
  TICKETED_VERSIONS,
} from "./publishing-addresses.ts";
import { type Routed, telling } from "./routed.ts";
import { applicationHeaders } from "./secure-headers.ts";
import type { UseCases } from "./statuses.ts";
import { manifestLimit, versionCalls } from "./versions.ts";

// What a call carries once its ticket is known to stand.
type Asked = {
  Variables: {
    ticketed: NonNullable<
      Awaited<ReturnType<ResolvePublishingTicket["execute"]>>
    >;
  };
};

// Every way of showing no ticket that stands is answered alike.
const unauthenticated = { message: () => problem(401, "unauthenticated") };

// What publishes a folder for an agent, and what that calls, as a function
// from a request to its response. The calls are those of the API at
// addresses of their own: there a session says who asks and the address
// which prototype, here the ticket says both. No request can then name
// another prototype than its ticket, and no route has to tell which of a
// cookie and a ticket counts: a route of the API reads no ticket, and none
// of these reads a cookie.
export function publishingEndpoints(
  deps: Pick<UseCases, "prepareVersion" | "publishVersion"> & {
    readonly resolvePublishingTicket: ResolvePublishingTicket;
    readonly spendAllowance: SpendAllowance;
    // The files the application serves, the script among them.
    readonly assets: ReadonlyMap<string, Uint8Array<ArrayBuffer>>;
    // Told each error that a request ends on without an answer of its own.
    readonly report: (error: unknown) => void;
    readonly routed?: Routed | undefined;
  },
): (request: Request) => Promise<Response> {
  const app = new Hono<Asked>();
  const versions = versionCalls(deps);
  app.use(telling(deps.routed));
  app.use(applicationHeaders());
  app.onError((error) => {
    if (error instanceof HTTPException) return error.getResponse();
    deps.report(error);
    return problem(500, "internal-error");
  });
  app.notFound(() => problem(404, "not-found"));

  // For anyone: it holds no secret, and says where its source is.
  app.get(PUBLISHER, (c) => {
    const script = deps.assets.get(PUBLISHER_FILE);
    return script === undefined
      ? problem(404, "not-found")
      : c.body(script, 200, {
          "content-type": "text/javascript; charset=utf-8",
          "cache-control": "no-cache",
        });
  });

  const calls = `${TICKETED_VERSIONS}/*`;
  // No page makes these calls, one of the application included.
  app.use(calls, async (c, next) =>
    c.req.header("origin") === undefined
      ? next()
      : problem(403, "cross-origin"),
  );
  app.use(
    calls,
    bearerAuth<Asked>({
      async verifyToken(token, c) {
        const ticket = parsePublishingTicket(token);
        if (!ticket.ok) return false;
        const ticketed = await deps.resolvePublishingTicket.execute({
          ticket: ticket.value,
        });
        if (ticketed === undefined) return false;
        c.set("ticketed", ticketed);
        return true;
      },
      noAuthenticationHeader: unauthenticated,
      invalidAuthenticationHeader: unauthenticated,
      invalidToken: unauthenticated,
    }),
  );
  // From the allowance of the tools: what a ticket does, its agent does.
  app.use(calls, async (c, next) => {
    const wait = await deps.spendAllowance.execute({
      agent: c.var.ticketed.actor,
      scope: "publish",
    });
    if (wait === undefined) return next();
    const refused = problem(429, "too-many-calls");
    refused.headers.set("retry-after", String(wait));
    return refused;
  });
  app.use(calls, manifestLimit());

  app.post(`${TICKETED_VERSIONS}/prepare`, (c) =>
    versions.prepare(c.req, c.var.ticketed),
  );
  app.post(TICKETED_VERSIONS, (c) => versions.publish(c.req, c.var.ticketed));

  return async (request) => app.fetch(request);
}
