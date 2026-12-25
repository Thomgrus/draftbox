// Where a browser goes to sign in, under the origin.
export const SIGN_IN = "/sign-in";

// Where the identity provider sends the browser back, under the origin.
export const SIGN_IN_RETURN = "/sign-in/callback";

// Where a browser goes to sign in and come back to a page of the
// application, a path and a query there.
export function signInFor(page: string): string {
  return `${SIGN_IN}?return=${encodeURIComponent(page)}`;
}
