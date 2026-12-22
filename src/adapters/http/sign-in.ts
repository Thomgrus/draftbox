import { Hono } from "hono";
import type {
  BeginSignIn,
  CompleteSignIn,
} from "../../application/ports/driving.ts";
import {
  NO_SIGN_IN_COOKIE,
  presentedSignIn,
  presentedToken,
  sessionCookie,
  signInCookie,
} from "./session-cookie.ts";

// The address the browser comes back to holds the proof of who signs in:
// no answer to it is kept, and a link followed from it does not tell it.
const HEADERS = {
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
};

// Where the identity provider sends the browser back, under the origin.
export const SIGN_IN_RETURN = "/sign-in/callback";

function answer(status: number, location?: string): Response {
  const response = new Response(null, { status, headers: HEADERS });
  if (location !== undefined) response.headers.set("location", location);
  return response;
}

// Signing in, as a function from a request to its response: /sign-in sends
// the browser to the identity provider, which sends it back to the return
// address, where it gets its session.
export function signInPages(deps: {
  readonly beginSignIn: BeginSignIn;
  readonly completeSignIn: CompleteSignIn;
  // Told each error that a request ends on without an answer of its own.
  readonly report: (error: unknown) => void;
}): (request: Request) => Promise<Response> {
  const app = new Hono();

  app.onError((error) => {
    deps.report(error);
    return answer(500);
  });
  app.notFound(() => answer(404));

  app.get("/sign-in", async () => {
    const { url, transaction } = await deps.beginSignIn.execute();
    const response = answer(303, url);
    response.headers.append("set-cookie", signInCookie(transaction));
    return response;
  });

  // Whatever comes of it, a transaction is for one return.
  app.use(SIGN_IN_RETURN, async (c, next) => {
    await next();
    c.res.headers.append("set-cookie", NO_SIGN_IN_COOKIE);
  });

  app.get(SIGN_IN_RETURN, async (c) => {
    const transaction = presentedSignIn(c.req.raw);
    if (transaction === undefined) return answer(400);
    const signedIn = await deps.completeSignIn.execute({
      returned: new URL(c.req.url).searchParams,
      transaction,
      presented: presentedToken(c.req.raw),
    });
    if (!signedIn.ok) return answer(403);
    const response = answer(303, "/");
    response.headers.append("set-cookie", sessionCookie(signedIn.value));
    return response;
  });

  return async (request) => app.fetch(request);
}
