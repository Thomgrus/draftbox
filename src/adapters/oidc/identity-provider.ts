import { validateAuthResponse } from "oauth4webapi";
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

// The provider refuses the code: it was used already, or was not given for
// this sign-in. A provider told a wrong address to come back to answers the
// same.
function isRefusal(error: unknown): boolean {
  return (
    error instanceof oidc.ResponseBodyError && error.error === "invalid_grant"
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
  const client = { client_id: settings.clientId };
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
    async finish(returned, transaction) {
      const parts = transaction.split(".");
      if (!isTransaction(parts)) return REFUSED;
      const [state, nonce, verifier] = parts;
      const back = new URL(settings.redirectUri);
      back.search = returned.toString();
      // Reading what came back asks the provider nothing: whatever is wrong
      // with it is the browser's doing, the person declining included.
      if (!returned.has("code")) return REFUSED;
      try {
        validateAuthResponse(config.serverMetadata(), client, back, state);
      } catch {
        return REFUSED;
      }
      let tokens: Awaited<ReturnType<typeof oidc.authorizationCodeGrant>>;
      try {
        tokens = await oidc.authorizationCodeGrant(config, back, {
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
      // The provider's word that the address is verified is all there is:
      // a provider that says so lightly lets the wrong person in.
      if (verified !== true || typeof address !== "string") return REFUSED;
      const email = parseEmail(address);
      return email.ok ? email : REFUSED;
    },
  };
}
