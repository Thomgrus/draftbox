import { type Context, Hono } from "hono";
import { getCookie } from "hono/cookie";
import type {
  BeginPass,
  RedeemPass,
  ResolvePrototypeSession,
  ServePrototypeFile,
} from "../../application/ports/driving.ts";
import { parsePassTicket } from "../../domain/pass.ts";
import { type PrototypeId, parsePrototypeId } from "../../domain/prototype.ts";
import { only, originAt, PASS_RETURN, passRequest } from "./pass-addresses.ts";
import { type Routed, telling } from "./routed.ts";
import { prototypeHeaders } from "./secure-headers.ts";
import {
  noPassLeaveCookie,
  passLeaveCookie,
  passLeavesAmong,
  presentedPassLeave,
  presentedPrototypeToken,
  prototypeSessionCookie,
} from "./session-cookie.ts";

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

// Whether someone is going to the address: following a link or typing it,
// not a page loading a part of itself or a script asking. Only a browser
// that says so is believed.
function isVisit(request: Request): boolean {
  return (
    request.method === "GET" &&
    request.headers.get("sec-fetch-mode") === "navigate" &&
    request.headers.get("sec-fetch-dest") === "document"
  );
}

// The longest address a browser is brought back to after its pass. It
// keeps one for each page it opened meanwhile, and shows them all at once.
const WANTED_LENGTH = 256;

// How many leaves a browser may keep at once. One that never comes back
// stays for minutes, and anyone can make a browser leave: without a bound,
// what it shows would outgrow what a server reads, and lock it out.
const LEAVES = 8;

// An answer on the way to a pass or back, which nothing keeps: each holds
// what works once.
function passing(status: number, headers: [string, string][]) {
  return new Response(null, {
    status,
    headers: [["cache-control", "no-store"], ...headers],
  });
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
  readonly beginPass: BeginPass;
  readonly redeemPass: RedeemPass;
  // Where the application answers, which hands out the passes.
  readonly origin: string;
  readonly domain: string;
  readonly report: (error: unknown) => void;
  readonly routed?: Routed | undefined;
}): (request: Request) => Promise<Response> {
  // Sends a browser to the application for a pass. It keeps what proves it
  // left, and the address to come back to.
  function leave(context: Context, url: URL, prototypeId: PrototypeId) {
    const { verifier, challenge } = deps.beginPass.execute();
    const asked = `${url.pathname}${url.search}`;
    const wanted = asked.length > WANTED_LENGTH ? "/" : asked;
    const kept = passLeavesAmong(Object.keys(getCookie(context)));
    // Those given up come back to a refusal, and may visit again.
    const givenUp = kept.length < LEAVES ? [] : kept;
    return passing(303, [
      ["location", passRequest(deps.origin, prototypeId, challenge)],
      ...givenUp.map((old): [string, string] => [
        "set-cookie",
        noPassLeaveCookie(old),
      ]),
      ["set-cookie", passLeaveCookie({ challenge, verifier, wanted })],
    ]);
  }

  // Takes the pass a browser brings back. No refusal sends it away again:
  // nothing goes round.
  async function comeBack(
    request: Request,
    url: URL,
    prototypeId: PrototypeId,
  ) {
    const ticket = parsePassTicket(only(url.searchParams, "ticket"));
    if (!ticket.ok) return passing(400, []);
    const redeemed = await deps.redeemPass.execute({
      ticket: ticket.value,
      prototypeId,
      left: (challenge) => presentedPassLeave(request, challenge),
    });
    if (!redeemed.ok) {
      return passing(redeemed.error === "pass-refused" ? 400 : 404, []);
    }
    const { token, left } = redeemed.value;
    return passing(303, [
      // Under this very host, whatever the browser kept: what follows
      // the origin only spells a path.
      ["location", `${originAt(deps.origin, url.hostname)}${left.wanted}`],
      ["set-cookie", noPassLeaveCookie(left.challenge)],
      ["set-cookie", prototypeSessionCookie(token)],
    ]);
  }

  async function viewerOf(request: Request, prototypeId: PrototypeId) {
    const token = presentedPrototypeToken(request);
    return token === undefined
      ? undefined
      : deps.resolvePrototypeSession.execute({ token, prototypeId });
  }

  async function serve(context: Context, url: URL, prototypeId: PrototypeId) {
    const request = context.req.raw;
    const viewer = await viewerOf(request, prototypeId);
    if (viewer === undefined) {
      return isVisit(request) ? leave(context, url, prototypeId) : refusal(401);
    }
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

  // Every path of a prototype is answered by the one route below.
  app.use(telling(deps.routed, "/*"));
  app.use(prototypeHeaders());
  // A browser may keep an answer, but asks again before each use, since the
  // viewer's access and the latest version both change.
  app.use(async (c, next) => {
    await next();
    if (!c.res.headers.has("cache-control")) {
      c.header("cache-control", "private, no-cache");
    }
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
    const url = new URL(request.url);
    const prototypeId = prototypeAt(url.hostname, deps.domain);
    if (prototypeId === undefined) return refusal(404);
    // A worker would stand between the browser and every later answer, and
    // go on serving a viewer whose access is over.
    if (request.headers.get("service-worker") === "script") {
      return refusal(403);
    }
    if (isAskedFromElsewhere(request)) return refusal(403);
    if (request.method === "GET" && url.pathname === PASS_RETURN) {
      return comeBack(request, url, prototypeId);
    }
    return serve(c, url, prototypeId);
  });

  return async (request) => app.fetch(request);
}
