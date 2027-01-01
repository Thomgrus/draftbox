import { type Context, Hono } from "hono";
import type {
  BeginSignIn,
  CompleteSignIn,
  IssuePass,
} from "../../application/ports/driving.ts";
import type { AccountAsked } from "../../application/ports/sign-in.ts";
import { parsePassChallenge } from "../../domain/pass.ts";
import { parsePrototypeId } from "../../domain/prototype.ts";
import type { SessionToken } from "../../domain/session.ts";
import { pageAt, pagePathOf } from "./page-path.ts";
import { only, PASS, passReturn } from "./pass-addresses.ts";
import { type Routed, telling } from "./routed.ts";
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
import {
  CHOOSE_ACCOUNT,
  SIGN_IN,
  SIGN_IN_RETURN,
} from "./sign-in-addresses.ts";
import { type Goal, type Refusal, refuse } from "./visits.ts";

// The addresses that signInPages answers at.
export const SIGN_IN_PATHS: readonly string[] = [PASS, SIGN_IN, SIGN_IN_RETURN];

// Where whoever asks is going, once a route knows it.
type Env = { Variables: { goal?: Goal | undefined } };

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
  readonly routed?: Routed | undefined;
}): (request: Request) => Promise<Response> {
  const app = new Hono<Env>();
  app.use(telling(deps.routed));

  // The address the browser comes back to holds the proof of who signs in:
  // a link followed from an answer does not tell it, and no answer is kept.
  app.use(applicationHeaders());
  app.use(async (c, next) => {
    await next();
    c.header("cache-control", "no-store");
  });
  app.onError((error, c) => {
    deps.report(error);
    return stopped(c, 500, "failed");
  });
  app.notFound((c) => c.body(null, 404));

  // Refuses a request, telling someone who visits how to try again to get
  // where they were going.
  function stopped(
    c: Context<Env>,
    status: Refusal["status"],
    why: "unfinished" | "failed",
  ) {
    const stop = { why, goal: c.var.goal };
    return refuse(c.req.raw, deps.origin, { status, stop });
  }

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

  // Begins a sign-in. The browser keeps what it wants once signed in, a
  // pass or a page, and forgets the other: no sign-in ends where an
  // earlier one that was given up was going.
  async function begin(
    c: Context,
    account: AccountAsked,
    pass: string,
    page: string,
  ) {
    const { url, transaction } = await deps.beginSignIn.execute({ account });
    for (const cookie of [signInCookie(transaction), pass, page]) {
      c.header("set-cookie", cookie, { append: true });
    }
    return c.redirect(url, 303);
  }

  // The answer is the same whether or not the prototype is there and
  // whoever asks may view it: that is told at the prototype's address, to
  // who brings the pass.
  app.get(PASS, async (c) => {
    const query = new URL(c.req.url).searchParams;
    const prototypeId = parsePrototypeId(only(query, "prototype"));
    const challenge = parsePassChallenge(only(query, "challenge"));
    if (!prototypeId.ok) return stopped(c, 400, "unfinished");
    c.set("goal", { prototypeId: prototypeId.value });
    if (!challenge.ok) return stopped(c, 400, "unfinished");
    const wanted = {
      prototypeId: prototypeId.value,
      challenge: challenge.value,
    };
    const token = presentedToken(c.req.raw);
    const to = token === undefined ? undefined : await passFor(token, wanted);
    return to === undefined
      ? begin(c, "any", passWantedCookie(wanted), NO_PAGE_WANTED_COOKIE)
      : c.redirect(to, 303);
  });

  app.get(SIGN_IN, async (c) => {
    const query = new URL(c.req.url).searchParams;
    const page = pagePathOf(only(query, "return"));
    c.set("goal", page && { page });
    return begin(
      c,
      query.has(CHOOSE_ACCOUNT) ? "chosen" : "any",
      NO_PASS_WANTED_COOKIE,
      page === undefined ? NO_PAGE_WANTED_COOKIE : pageWantedCookie(page),
    );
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
      const wanted = presentedPassWanted(c.req.raw);
      const page = presentedPageWanted(c.req.raw);
      c.set("goal", wanted ?? (page && { page }));
      const signedIn = await deps.completeSignIn.execute({
        returned: new URL(c.req.url).searchParams,
        transaction: presentedSignIn(c.req.raw),
        presented: presentedToken(c.req.raw),
      });
      if (!signedIn.ok) return stopped(c, 403, "unfinished");
      c.header("set-cookie", sessionCookie(signedIn.value));
      // The pass is issued here, not by sending the browser to ask again:
      // a browser that keeps no session would go round for ever.
      const to =
        wanted === undefined
          ? undefined
          : await passFor(signedIn.value, wanted);
      if (to !== undefined) return c.redirect(to, 303);
      return c.redirect(
        page === undefined ? "/" : pageAt(deps.origin, page),
        303,
      );
    },
  );

  return async (request) => app.fetch(request);
}
