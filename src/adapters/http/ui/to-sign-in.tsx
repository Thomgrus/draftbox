import type { Context } from "hono";
import { SIGN_IN } from "./routes.ts";
import { GoingOnPage } from "./views/going-on.tsx";
import type { Frame } from "./views/layout.tsx";

// Has who is not signed in sign in, then come back to page, a path and a
// query of the application that a browser gets. The one way there for what
// the pages answer: signing in leads to the identity provider, where some
// browsers let no form be redirected, so that a form is answered with a
// page that goes on by itself.
export function toSignIn(c: Context, frame: Frame, page: string) {
  const next = `${SIGN_IN}?return=${encodeURIComponent(page)}`;
  return c.req.method === "POST"
    ? c.html(<GoingOnPage frame={frame} next={next} />)
    : c.redirect(next, 303);
}
