import { serialize } from "hono/utils/cookie";
import type { ResolveSession } from "../../application/ports/driving.ts";
import type { Email } from "../../domain/email.ts";
import { parseSessionToken, type SessionToken } from "../../domain/session.ts";

// A browser takes a cookie of this name only from the host itself, over an
// encrypted connection: no other host, a prototype's for one, can plant it.
const NAME = "__Host-session";

const ATTRIBUTES = {
  path: "/",
  secure: true,
  httpOnly: true,
  sameSite: "Lax",
} as const;

// Tells the browser to forget the session cookie.
export const NO_SESSION_COOKIE = serialize(NAME, "", {
  ...ATTRIBUTES,
  maxAge: 0,
});

// The token the request shows, or undefined when it shows none, several, or
// something that is no token. A browser holds one cookie of this name at
// most, so several are not a browser's doing.
export function presentedToken(request: Request): SessionToken | undefined {
  const cookies = request.headers.get("cookie");
  if (cookies === null) return undefined;
  const shown = cookies
    .split(";")
    .map((pair) => pair.trim())
    .filter((pair) => pair.startsWith(`${NAME}=`));
  const [only, ...others] = shown;
  if (only === undefined || others.length > 0) return undefined;
  const parsed = parseSessionToken(only.slice(NAME.length + 1));
  return parsed.ok ? parsed.value : undefined;
}

// Who sends the request, or undefined when it carries no session that
// still stands.
export async function signedIn(
  request: Request,
  resolveSession: ResolveSession,
): Promise<Email | undefined> {
  const token = presentedToken(request);
  return token === undefined ? undefined : resolveSession.execute({ token });
}
