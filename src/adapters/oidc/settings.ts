import type { Brand } from "../../domain/brand.ts";
import type { Result } from "../../domain/result.ts";

// The name an OpenID Connect provider goes by: an https URL as URLs are
// spelled, with a path when the provider has one. Whether a provider
// answers there is left to the first request.
type OidcIssuer = Brand<string, "OidcIssuer">;
type OidcClientId = Brand<string, "OidcClientId">;
type OidcClientSecret = Brand<string, "OidcClientSecret">;

// What it takes to sign in with one OpenID Connect provider.
export type OidcSettings = {
  readonly issuer: OidcIssuer;
  // What the provider knows the application by.
  readonly clientId: OidcClientId;
  readonly clientSecret: OidcClientSecret;
  // Where the provider sends the browser back.
  readonly redirectUri: string;
};

// The secret travels to the provider, and who signs in is what it answers.
function isIssuer(input: string): input is OidcIssuer {
  if (!URL.canParse(input)) return false;
  const url = new URL(input);
  const spelled = `${url.origin}${url.pathname}`;
  return (
    url.protocol === "https:" && (spelled === input || spelled === `${input}/`)
  );
}

// Visible ASCII. One pasted with a space, a line end or any other character
// would be unknown to the provider, so it is refused here and not at the
// first sign-in.
const VISIBLE = /^[\x21-\x7e]+$/;

function isClientId(input: string): input is OidcClientId {
  return VISIBLE.test(input);
}

function isClientSecret(input: string): input is OidcClientSecret {
  return VISIBLE.test(input);
}

export type OidcSettingsError =
  | "missing-identity-issuer"
  | "invalid-identity-issuer"
  | "missing-identity-client-id"
  | "invalid-identity-client-id"
  | "missing-identity-client-secret"
  | "invalid-identity-client-secret";

export function parseOidcSettings(input: {
  readonly issuer: string | undefined;
  readonly clientId: string | undefined;
  readonly clientSecret: string | undefined;
  readonly redirectUri: string;
}): Result<OidcSettings, OidcSettingsError> {
  const { issuer, clientId, clientSecret, redirectUri } = input;
  if (issuer === undefined) {
    return { ok: false, error: "missing-identity-issuer" };
  }
  if (!isIssuer(issuer)) {
    return { ok: false, error: "invalid-identity-issuer" };
  }
  if (clientId === undefined) {
    return { ok: false, error: "missing-identity-client-id" };
  }
  if (!isClientId(clientId)) {
    return { ok: false, error: "invalid-identity-client-id" };
  }
  if (clientSecret === undefined) {
    return { ok: false, error: "missing-identity-client-secret" };
  }
  if (!isClientSecret(clientSecret)) {
    return { ok: false, error: "invalid-identity-client-secret" };
  }
  return { ok: true, value: { issuer, clientId, clientSecret, redirectUri } };
}
