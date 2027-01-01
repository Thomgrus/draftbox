import * as oidc from "openid-client";
import type { IdentityProvider } from "../../application/ports/driven.ts";
import { parseSignInTransaction } from "../../application/ports/sign-in.ts";
import { parseEmail } from "../../domain/email.ts";
import { drawn } from "../system/drawn.ts";
import type { OidcSettings } from "./settings.ts";

const REFUSED = { ok: false, error: "sign-in-refused" } as const;

// A transaction is the PKCE verifier, the state and the nonce of one
// sign-in, each drawn by the library. None may be empty: the library fails
// on an empty state or nonce, and leaves an empty verifier out.
function isTransaction(parts: string[]): parts is [string, string, string] {
  return parts.length === 3 && !parts.includes("");
}

// Someone declined, or the provider refuses the code: used already, or not
// given for this verifier.
function isRefusal(error: unknown): boolean {
  return (
    (error instanceof oidc.AuthorizationResponseError &&
      error.error === "access_denied") ||
    (error instanceof oidc.ResponseBodyError && error.error === "invalid_grant")
  );
}

// What came back, or what the provider then answered, does not prove this
// sign-in, and not for one of the reasons above. A browser causes each of
// these by altering what it keeps, where it is sent or what it brings back,
// and so does a provider that answers wrongly: the library tells the two
// apart by its messages alone.
const DOUBTS: ReadonlySet<string | undefined> = new Set([
  "OAUTH_INVALID_RESPONSE",
  "OAUTH_JWT_CLAIM_COMPARISON_FAILED",
  "OAUTH_UNSUPPORTED_OPERATION",
]);

function isDoubt(error: unknown): boolean {
  return (
    error instanceof oidc.AuthorizationResponseError ||
    (error instanceof oidc.ResponseBodyError &&
      error.error === "invalid_request") ||
    (error instanceof oidc.ClientError && DOUBTS.has(error.code))
  );
}

// Signs in with any OpenID Connect provider, by the authorization code flow.
// Refuses a sign-in that the provider's answer does not prove, and tells
// report why when the library cannot say whose doing it is. Fails when the
// provider cannot be asked or does not know the application.
// Asks the issuer how it works once, here, over an encrypted connection,
// and fails when it has no answer within patience seconds.
export async function oidcIdentityProvider(
  settings: OidcSettings,
  patience: number,
  report: (error: unknown) => void,
): Promise<IdentityProvider> {
  const config = await oidc.discovery(
    new URL(settings.issuer),
    settings.clientId,
    settings.clientSecret,
    undefined,
    { timeout: patience },
  );
  return {
    async begin(account) {
      const verifier = oidc.randomPKCECodeVerifier();
      const state = oidc.randomState();
      const nonce = oidc.randomNonce();
      const url = oidc.buildAuthorizationUrl(config, {
        redirect_uri: settings.redirectUri,
        scope: "openid email",
        state,
        nonce,
        code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
        code_challenge_method: "S256",
        // OpenID Connect Core, 3.1.2.1: the provider asks, even of someone
        // it knows, or answers with an error.
        ...(account === "chosen" && { prompt: "select_account" }),
      });
      return {
        url: url.href,
        transaction: drawn(
          parseSignInTransaction([verifier, state, nonce].join(".")),
        ),
      };
    },
    async finish(returned, transaction) {
      const parts = transaction.split(".");
      if (!isTransaction(parts)) return REFUSED;
      const [pkceCodeVerifier, expectedState, expectedNonce] = parts;
      const back = new URL(settings.redirectUri);
      back.search = returned.toString();
      let tokens: Awaited<ReturnType<typeof oidc.authorizationCodeGrant>>;
      try {
        tokens = await oidc.authorizationCodeGrant(config, back, {
          expectedState,
          expectedNonce,
          pkceCodeVerifier,
        });
      } catch (error) {
        if (isRefusal(error)) return REFUSED;
        if (!isDoubt(error)) throw error;
        report(error);
        return REFUSED;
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
