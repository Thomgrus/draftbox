// Where the authorization server answers, under the origin: the addresses
// a client of OAuth asks at, as the document at the first one tells it.

// What the server is and where the others are (RFC 8414).
export const AUTHORIZATION_METADATA = "/.well-known/oauth-authorization-server";

// Where a client sends the browser of the person it asks to act for.
export const AUTHORIZATION = "/oauth/authorize";

// Where that browser comes back once the person was asked something.
export const AUTHORIZATION_RESUMED = "/oauth/authorize/:uid";

// Where a client exchanges a code or a refresh token for tokens.
export const TOKEN = "/oauth/token";

// What those tokens are for: where agents call the application. Nothing
// answers there yet.
export const MCP = "/mcp";

// Whether the authorization server answers at a path.
export function isAuthorizationAddress(path: string): boolean {
  return path === AUTHORIZATION_METADATA || path.startsWith("/oauth/");
}
