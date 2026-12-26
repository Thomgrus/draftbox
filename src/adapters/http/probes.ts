import { Hono } from "hono";
import { type Routed, telling } from "./routed.ts";
import { applicationHeaders } from "./secure-headers.ts";

// By the names Kubernetes gives the probes of its own servers.
const LIVE = "/livez";
const READY = "/readyz";

export const PROBE_PATHS: readonly string[] = [LIVE, READY];

// Each answer holds for the instant it is given only.
const HEADERS = { "cache-control": "no-store" };

// What an orchestrator asks of an instance: whether its process answers,
// and whether it can serve requests. Each answer is a yes or a no and
// tells nothing else, such as why or what runs.
export function probes(deps: {
  // Never rejects.
  readonly ready: () => Promise<boolean>;
  readonly routed?: Routed | undefined;
}): (request: Request) => Promise<Response> {
  const app = new Hono();
  app.use(telling(deps.routed));

  app.use(applicationHeaders());
  // Asks nothing else: an orchestrator restarts an instance that says no,
  // and a dependency that is down would have every instance restarted.
  app.get(LIVE, (c) => c.text("ok", 200, HEADERS));
  app.get(READY, async (c) =>
    (await deps.ready())
      ? c.text("ok", 200, HEADERS)
      : c.body(null, 503, HEADERS),
  );

  return async (request) => app.fetch(request);
}
