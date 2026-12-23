import { Hono } from "hono";
import type {
  ResolvePrototypeSession,
  ServePrototypeFile,
} from "../../application/ports/driving.ts";
import { type PrototypeId, parsePrototypeId } from "../../domain/prototype.ts";
import { prototypeHeaders } from "./secure-headers.ts";
import { presentedPrototypeToken } from "./session-cookie.ts";

const METHODS = ["GET", "HEAD"];

function refusal(status: number, headers: Record<string, string> = {}) {
  return new Response(null, { status, headers });
}

// Whether a page of another origin, a prototype for one, makes the browser
// ask, other than by sending someone to the address. A browser that does
// not tell is let through: one that does cannot be made to hide it.
function isAskedFromElsewhere(request: Request): boolean {
  const from = request.headers.get("sec-fetch-site");
  return (
    from !== null &&
    from !== "same-origin" &&
    from !== "none" &&
    request.headers.get("sec-fetch-dest") !== "document"
  );
}

// The prototype whose site lives at hostname, the subdomain of domain named
// after its id.
function prototypeAt(hostname: string, domain: string) {
  const suffix = `.${domain}`;
  if (!hostname.endsWith(suffix)) return undefined;
  const parsed = parsePrototypeId(hostname.slice(0, -suffix.length));
  return parsed.ok ? parsed.value : undefined;
}

// Whether the browser already has the content, going by its If-None-Match.
function hasAlready(request: Request, etag: string): boolean {
  const known = request.headers.get("if-none-match");
  if (known === null) return false;
  return known
    .split(",")
    .map((candidate) => candidate.trim())
    .some((tag) => tag === "*" || tag === etag || tag === `W/${etag}`);
}

// Serves each prototype's latest version at the root of its own subdomain of
// domain, to who may view it.
export function prototypeSite(deps: {
  readonly servePrototypeFile: ServePrototypeFile;
  readonly resolvePrototypeSession: ResolvePrototypeSession;
  readonly domain: string;
  readonly report: (error: unknown) => void;
}): (request: Request) => Promise<Response> {
  async function serve(request: Request, prototypeId: PrototypeId) {
    const token = presentedPrototypeToken(request);
    if (token === undefined) return refusal(401);
    const viewer = await deps.resolvePrototypeSession.execute({
      token,
      prototypeId,
    });
    if (viewer === undefined) return refusal(401);
    const url = new URL(request.url);
    let path: string;
    try {
      path = decodeURIComponent(url.pathname.slice(1));
    } catch {
      return refusal(404);
    }
    const served = await deps.servePrototypeFile.execute({
      viewer,
      prototypeId,
      path,
    });
    if (!served.ok) return refusal(404);
    if (served.value.kind === "redirect") {
      const to = served.value.to.split("/").map(encodeURIComponent).join("/");
      return refusal(302, { location: `/${to}${url.search}` });
    }
    const { file, contentType, content } = served.value;
    const etag = `"${file.hash}"`;
    if (hasAlready(request, etag)) return refusal(304, { etag });
    return new Response(request.method === "HEAD" ? null : await content(), {
      headers: {
        "content-type": contentType,
        "content-length": String(file.size),
        etag,
      },
    });
  }

  const app = new Hono();

  app.use(prototypeHeaders());
  // A browser may keep an answer, but asks again before each use, since the
  // viewer's access and the latest version both change.
  app.use(async (c, next) => {
    await next();
    c.header("cache-control", "private, no-cache");
  });
  app.onError((error) => {
    deps.report(error);
    return refusal(500);
  });

  app.all("*", async (c) => {
    const request = c.req.raw;
    if (!METHODS.includes(request.method)) {
      return refusal(405, { allow: METHODS.join(", ") });
    }
    const hostname = new URL(request.url).hostname;
    const prototypeId = prototypeAt(hostname, deps.domain);
    if (prototypeId === undefined) return refusal(404);
    // A worker would stand between the browser and every later answer, and
    // go on serving a viewer whose access is over.
    if (request.headers.get("service-worker") === "script") {
      return refusal(403);
    }
    if (isAskedFromElsewhere(request)) return refusal(403);
    return serve(request, prototypeId);
  });

  return async (request) => app.fetch(request);
}
