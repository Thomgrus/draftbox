import { createHash } from "node:crypto";
import * as oidc from "openid-client";
import type { IdentityProvider } from "../../application/ports/driven.ts";
import { parseSignInTransaction } from "../../application/ports/sign-in.ts";
import { parseEmail } from "../../domain/email.ts";
import { drawn } from "../system/drawn.ts";

const REFUSED = { ok: false, error: "sign-in-refused" } as const;

// A transaction is the PKCE verifier of one sign-in. The state and the
// nonce are digests of it, so a browser has one thing to keep.
function digest(text: string): string {
  return createHash("sha256").update(text).digest("base64url");
}

function stateOf(verifier: string): string {
  return digest(`state ${verifier}`);
}

function nonceOf(verifier: string): string {
  return digest(`nonce ${verifier}`);
}

// What came back, or what the provider then answered, does not prove this
// sign-in: someone declined, the provider refuses the code, or it vouches
// for something else than was asked. A browser causes each of these by
// altering what it keeps, where it is sent or what it brings back. A
// provider that cannot be asked, or that does not know the application, is
// a failure instead.
const REFUSALS: ReadonlySet<unknown> = new Set([
  "invalid_grant",
  "invalid_request",
]);
const MISMATCHES: ReadonlySet<unknown> = new Set([
  "OAUTH_INVALID_RESPONSE",
  "OAUTH_JWT_CLAIM_COMPARISON_FAILED",
  "OAUTH_UNSUPPORTED_OPERATION",
]);

function isRefusal(error: unknown): boolean {
  return (
    error instanceof oidc.AuthorizationResponseError ||
    (error instanceof oidc.ResponseBodyError && REFUSALS.has(error.error)) ||
    (error instanceof oidc.ClientError && MISMATCHES.has(error.code))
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
// Asks the issuer how it works once, here, over an encrypted connection,
// and fails when it has no answer within patience seconds.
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
      const verifier = oidc.randomPKCECodeVerifier();
      const url = oidc.buildAuthorizationUrl(config, {
        redirect_uri: settings.redirectUri,
        scope: "openid email",
        state: stateOf(verifier),
        nonce: nonceOf(verifier),
        code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
        code_challenge_method: "S256",
      });
      return {
        url: url.href,
        transaction: drawn(parseSignInTransaction(verifier)),
      };
    },
    async finish(returned, verifier) {
      const back = new URL(settings.redirectUri);
      back.search = returned.toString();
      let tokens: Awaited<ReturnType<typeof oidc.authorizationCodeGrant>>;
      try {
        tokens = await oidc.authorizationCodeGrant(config, back, {
          expectedState: stateOf(verifier),
          expectedNonce: nonceOf(verifier),
          pkceCodeVerifier: verifier,
        });
      } catch (error) {
        if (isRefusal(error)) return REFUSED;
        throw error;
      }
      const { email: address, email_verified: verified } = {
        ...tokens.claims(),
      };
      // The provider's word that the address is verified is all there is:
      // a provider that says so lightly lets the wrong person in.
      if (verified !== true || typeof address !== "string") return REFUSED;
      const email = parseEmail(address);
      return email.ok ? email : REFUSED;
    },
  };
}
