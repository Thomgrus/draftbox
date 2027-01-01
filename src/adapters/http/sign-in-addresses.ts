// Where a browser goes to sign in, under the origin.
export const SIGN_IN = "/sign-in";

// Where the identity provider sends the browser back, under the origin.
export const SIGN_IN_RETURN = "/sign-in/callback";

// What the query of SIGN_IN names for someone to be asked which account they
// sign in with, even by an identity provider that knows them already.
export const CHOOSE_ACCOUNT = "choose-account";
