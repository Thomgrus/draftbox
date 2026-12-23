import { Hono } from "hono";
import type {
  BeginSignIn,
  CompleteSignIn,
} from "../../application/ports/driving.ts";
import { applicationHeaders } from "./secure-headers.ts";
import {
  NO_SIGN_IN_COOKIE,
  presentedSignIn,
  presentedToken,
  sessionCookie,
  signInCookie,
} from "./session-cookie.ts";

// Where the identity provider sends the browser back, under the origin.
export const SIGN_IN_RETURN = "/sign-in/callback";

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

  // The address the browser comes back to holds the proof of who signs in:
  // a link followed from an answer does not tell it, and no answer is kept.
  app.use(applicationHeaders());
  app.use(async (c, next) => {
    await next();
    c.header("cache-control", "no-store");
  });
  app.onError((error, c) => {
    deps.report(error);
    return c.body(null, 500);
  });
  app.notFound((c) => c.body(null, 404));

  app.get("/sign-in", async (c) => {
    const { url, transaction } = await deps.beginSignIn.execute();
    c.header("set-cookie", signInCookie(transaction));
    return c.redirect(url, 303);
  });

  app.get(
    SIGN_IN_RETURN,
    // Whatever comes of it, a transaction is for one return.
    async (c, next) => {
      await next();
      c.header("set-cookie", NO_SIGN_IN_COOKIE, { append: true });
    },
    async (c) => {
      const transaction = presentedSignIn(c.req.raw);
      if (transaction === undefined) return c.body(null, 400);
      const signedIn = await deps.completeSignIn.execute({
        returned: new URL(c.req.url).searchParams,
        transaction,
        presented: presentedToken(c.req.raw),
      });
      if (!signedIn.ok) return c.body(null, 403);
      c.header("set-cookie", sessionCookie(signedIn.value));
      return c.redirect("/", 303);
    },
  );

  return async (request) => app.fetch(request);
}
