import { createHash } from "node:crypto";
import { validateAuthResponse } from "oauth4webapi";
import * as oidc from "openid-client";
import type { IdentityProvider } from "../../application/ports/driven.ts";
import { parseSignInTransaction } from "../../application/ports/sign-in.ts";
import { parseEmail } from "../../domain/email.ts";
import { drawn } from "../system/drawn.ts";

const REFUSED = { ok: false, error: "sign-in-refused" } as const;

// A transaction is the nonce and the PKCE verifier of one sign-in, with a
// dot between them. The state is a digest of it: a transaction that was
// altered no longer goes with what the provider gave the browser to bring
// back, so what is cut out of it below needs no check of its own. A browser
// that forges the two alike only fails its own sign-in, as an error.
function stateOf(transaction: string): string {
  return createHash("sha256").update(transaction).digest("base64url");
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
      const nonce = oidc.randomNonce();
      const verifier = oidc.randomPKCECodeVerifier();
      const transaction = drawn(
        parseSignInTransaction([nonce, verifier].join(".")),
      );
      const url = oidc.buildAuthorizationUrl(config, {
        redirect_uri: settings.redirectUri,
        scope: "openid email",
        state: stateOf(transaction),
        nonce,
        code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
        code_challenge_method: "S256",
      });
      return { url: url.href, transaction };
    },
    async finish(returned, transaction) {
      const dot = transaction.indexOf(".");
      const nonce = transaction.slice(0, dot);
      const verifier = transaction.slice(dot + 1);
      const state = stateOf(transaction);
      const back = new URL(settings.redirectUri);
      back.search = returned.toString();
      // Reading what came back asks the provider nothing: whatever is wrong
      // with it is the browser's doing, the person declining included.
      const [code, ...others] = returned.getAll("code");
      if (!code || others.length > 0) return REFUSED;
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
