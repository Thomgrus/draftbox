import { Hono } from "hono";
import type { Site } from "../../application/ports/site.ts";
import { prototypeHeaders } from "./secure-headers.ts";
import { siteAnswer, sitePath } from "./site-answer.ts";

// Serves one site at the root of whatever address it is reached at, to
// whoever reaches it: as its visitors get it, and with no session asked for.
// Who gave the site is the one who knows when it does not answer: that is
// told nobody here.
export function shownSite(site: Site): (request: Request) => Promise<Response> {
  const app = new Hono();
  app.use(prototypeHeaders());
  app.onError(() => new Response(null, { status: 500 }));
  app.notFound(() => new Response(null, { status: 404 }));
  // And HEAD, which Hono answers as it does GET.
  app.get("*", async (c) => {
    const url = new URL(c.req.url);
    const path = sitePath(url);
    const served = path === undefined ? undefined : await site(path);
    return served === undefined
      ? c.notFound()
      : siteAnswer(c.req.raw, url, served);
  });
  return async (request) => app.fetch(request);
}
