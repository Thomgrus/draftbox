import * as oidc from "openid-client";
import type { IdentityProvider } from "../../application/ports/driven.ts";
import { parseSignInTransaction } from "../../application/ports/sign-in.ts";
import { parseEmail } from "../../domain/email.ts";
import { drawn } from "../system/drawn.ts";

const REFUSED = { ok: false, error: "sign-in-refused" } as const;

// A transaction is the state, the nonce and the PKCE verifier of one
// sign-in, with dots between them. None of the three holds a dot.
function isTransaction(parts: string[]): parts is [string, string, string] {
  return parts.length === 3;
}

// What the provider answers to a browser's doing: someone declined, or the
// code brought back is not one the provider will take, used already or
// begun by another browser. Anything else is the provider or the
// configuration failing.
function isRefusal(error: unknown): boolean {
  return (
    error instanceof oidc.AuthorizationResponseError ||
    (error instanceof oidc.ResponseBodyError && error.error === "invalid_grant")
  );
}

export type OidcSettings = {
  readonly issuer: string;
  readonly clientId: string;
  readonly clientSecret: string;
  // Where the provider sends the browser back.
  readonly redirectUri: string;
};

// Signs in with any OpenID Connect provider, by the authorization code flow.
// Asks the issuer how it works once, here, and waits for each of its answers
// for patience seconds at most. Speaks to the provider over encrypted
// connections only.
export async function oidcIdentityProvider(
  settings: OidcSettings,
  patience: number,
): Promise<IdentityProvider> {
  const config = await oidc.discovery(
    new URL(settings.issuer),
    settings.clientId,
    settings.clientSecret,
    undefined,
    { timeout: patience },
  );
  return {
    async begin() {
      const state = oidc.randomState();
      const nonce = oidc.randomNonce();
      const verifier = oidc.randomPKCECodeVerifier();
      const url = oidc.buildAuthorizationUrl(config, {
        redirect_uri: settings.redirectUri,
        scope: "openid email",
        state,
        nonce,
        code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
        code_challenge_method: "S256",
      });
      const transaction = drawn(
        parseSignInTransaction([state, nonce, verifier].join(".")),
      );
      return { url: url.href, transaction };
    },
    async finish(returnedTo, transaction) {
      const parts = transaction.split(".");
      if (!isTransaction(parts)) return REFUSED;
      const [state, nonce, verifier] = parts;
      const returned = new URL(returnedTo);
      // The library checks this too, but tells it apart from a provider
      // that answers wrongly by its message alone.
      if (returned.searchParams.get("state") !== state) return REFUSED;
      let tokens: Awaited<ReturnType<typeof oidc.authorizationCodeGrant>>;
      try {
        tokens = await oidc.authorizationCodeGrant(config, returned, {
          expectedState: state,
          expectedNonce: nonce,
          pkceCodeVerifier: verifier,
        });
      } catch (error) {
        if (isRefusal(error)) return REFUSED;
        throw error;
      }
      const { email: address, email_verified: verified } = {
        ...tokens.claims(),
      };
      // A provider vouches only for an address it has verified. Some say
      // verified of an address checked once, long ago, that they do not
      // host: whoever held it then still signs in with it.
      if (verified !== true || typeof address !== "string") return REFUSED;
      const email = parseEmail(address);
      return email.ok ? email : REFUSED;
    },
  };
}
