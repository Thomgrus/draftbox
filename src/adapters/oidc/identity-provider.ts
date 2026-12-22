import { createHash } from "node:crypto";
import { validateAuthResponse } from "oauth4webapi";
import * as oidc from "openid-client";
import type { IdentityProvider } from "../../application/ports/driven.ts";
import { parseSignInTransaction } from "../../application/ports/sign-in.ts";
import { parseEmail } from "../../domain/email.ts";
import { drawn } from "../system/drawn.ts";

const REFUSED = { ok: false, error: "sign-in-refused" } as const;

// A transaction is the PKCE verifier of one sign-in, 32 random bytes in
// base64url. The state and the nonce are digests of it: all that a browser
// can alter is the verifier, and the provider takes no code with another.
const VERIFIER_LENGTH = 43;

function digest(text: string): string {
  return createHash("sha256").update(text).digest("base64url");
}

function stateOf(verifier: string): string {
  return digest(`state ${verifier}`);
}

function nonceOf(verifier: string): string {
  return digest(`nonce ${verifier}`);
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
      // The provider answers a verifier of another length as it answers a
      // request that is wrong, which is not for a browser to cause.
      if (verifier.length !== VERIFIER_LENGTH) return REFUSED;
      const state = stateOf(verifier);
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
