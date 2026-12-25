import { Hono } from "hono";
import type {
  BeginSignIn,
  CompleteSignIn,
  IssuePass,
} from "../../application/ports/driving.ts";
import { parsePassChallenge } from "../../domain/pass.ts";
import { parsePrototypeId } from "../../domain/prototype.ts";
import type { SessionToken } from "../../domain/session.ts";
import { only, PASS, passReturn } from "./pass-addresses.ts";
import { applicationHeaders } from "./secure-headers.ts";
import {
  NO_PAGE_WANTED_COOKIE,
  NO_PASS_WANTED_COOKIE,
  NO_SIGN_IN_COOKIE,
  type PassWanted,
  pageWantedCookie,
  passWantedCookie,
  presentedPageWanted,
  presentedPassWanted,
  presentedSignIn,
  presentedToken,
  sessionCookie,
  signInCookie,
} from "./session-cookie.ts";
import { SIGN_IN, SIGN_IN_RETURN } from "./sign-in-addresses.ts";

// The addresses that signInPages answers at.
export const SIGN_IN_PATHS: readonly string[] = [PASS, SIGN_IN, SIGN_IN_RETURN];

// Signing in, as a function from a request to its response: /sign-in sends
// the browser to the identity provider, which sends it back to the return
// address, where it gets its session and goes on to the page it had asked
// /sign-in to return to, if any. /pass hands a browser that came from
// the address of a prototype the pass to bring back there, once it has
// signed in.
export function signInPages(deps: {
  readonly beginSignIn: BeginSignIn;
  readonly completeSignIn: CompleteSignIn;
  readonly issuePass: IssuePass;
  readonly origin: string;
  // Each prototype answers at the subdomain of this domain named after its
  // id.
  readonly prototypesDomain: string;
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

  // Where a pass for the session of a token is brought, or undefined when
  // that session is over.
  async function passFor(token: SessionToken, wanted: PassWanted) {
    const ticket = await deps.issuePass.execute({ token, ...wanted });
    return ticket === undefined
      ? undefined
      : passReturn(
          deps.origin,
          deps.prototypesDomain,
          wanted.prototypeId,
          ticket,
        );
  }

  // The answer is the same whether or not the prototype is there and
  // whoever asks may view it: that is told at the prototype's address, to
  // who brings the pass.
  app.get(PASS, async (c) => {
    const query = new URL(c.req.url).searchParams;
    const prototypeId = parsePrototypeId(only(query, "prototype"));
    const challenge = parsePassChallenge(only(query, "challenge"));
    if (!prototypeId.ok || !challenge.ok) return c.body(null, 400);
    const wanted = {
      prototypeId: prototypeId.value,
      challenge: challenge.value,
    };
    const token = presentedToken(c.req.raw);
    const to = token === undefined ? undefined : await passFor(token, wanted);
    if (to === undefined) {
      c.header("set-cookie", passWantedCookie(wanted));
      return c.redirect(SIGN_IN, 303);
    }
    return c.redirect(to, 303);
  });

  // The page to come back to is kept at each sign-in, so that none comes
  // back to the page of an earlier one that was given up.
  app.get(SIGN_IN, async (c) => {
    const { url, transaction } = await deps.beginSignIn.execute();
    const page = only(new URL(c.req.url).searchParams, "return");
    c.header("set-cookie", signInCookie(transaction));
    c.header("set-cookie", pageWantedCookie(page), { append: true });
    return c.redirect(url, 303);
  });

  app.get(
    SIGN_IN_RETURN,
    // Whatever comes of it, a transaction is for one return, and so are
    // the pass and the page that were wanted before it.
    async (c, next) => {
      await next();
      c.header("set-cookie", NO_SIGN_IN_COOKIE, { append: true });
      c.header("set-cookie", NO_PASS_WANTED_COOKIE, { append: true });
      c.header("set-cookie", NO_PAGE_WANTED_COOKIE, { append: true });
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
      // The pass is issued here, not by sending the browser to ask again:
      // a browser that keeps no session would go round for ever.
      const wanted = presentedPassWanted(c.req.raw);
      const to =
        wanted === undefined
          ? undefined
          : await passFor(signedIn.value, wanted);
      if (to !== undefined) return c.redirect(to, 303);
      // A page is a path of this host: under the origin, it leads nowhere
      // else, whatever it holds.
      const page = presentedPageWanted(c.req.raw);
      return c.redirect(
        page === undefined ? "/" : `${deps.origin}${page}`,
        303,
      );
    },
  );

  return async (request) => app.fetch(request);
}
