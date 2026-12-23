import { serialize } from "hono/utils/cookie";
import type { ResolveSession } from "../../application/ports/driving.ts";
import {
  parseSignInTransaction,
  type SignInTransaction,
} from "../../application/ports/sign-in.ts";
import type { Email } from "../../domain/email.ts";
import { LIMITS } from "../../domain/limits.ts";
import type { Result } from "../../domain/result.ts";
import {
  type PrototypeSessionToken,
  parsePrototypeSessionToken,
  parseSessionToken,
  type SessionToken,
} from "../../domain/session.ts";

// A browser takes a cookie of such a name only from the host itself, over
// an encrypted connection: no other host, a prototype's for one, can plant
// it.
const SESSION = "__Host-session";
const SIGN_IN = "__Host-sign-in";
const PROTOTYPE_SESSION = "__Host-prototype-session";

// Kept from scripts. Sent when a link followed elsewhere brings the browser
// here, as the identity provider does and as a link to the application
// does, and with nothing else another site makes the browser ask.
const ATTRIBUTES = {
  path: "/",
  secure: true,
  httpOnly: true,
  sameSite: "Lax",
} as const;

const FORGOTTEN = { path: "/", secure: true, maxAge: 0 } as const;

// Tells the browser to forget the session cookie.
export const NO_SESSION_COOKIE = serialize(SESSION, "", FORGOTTEN);

// Tells the browser to forget the transaction of its sign-in.
export const NO_SIGN_IN_COOKIE = serialize(SIGN_IN, "", FORGOTTEN);

// Tells the browser to keep its session for as long as a session may last.
export function sessionCookie(token: SessionToken): string {
  return serialize(SESSION, token, {
    ...ATTRIBUTES,
    maxAge: LIMITS.sessionAge / 1000,
  });
}

// Tells the browser to keep the transaction of a sign-in for as long as
// someone may take to prove who they are.
export function signInCookie(transaction: SignInTransaction): string {
  return serialize(SIGN_IN, transaction, {
    ...ATTRIBUTES,
    maxAge: LIMITS.signInTime / 1000,
  });
}

// What the cookie of this name that the request shows parses to, or
// undefined when it shows none, several, or one that does not parse. A
// browser holds one cookie of such a name at most: several come from
// something else, which is not told which one would have counted. Hono's
// own reading keeps the first of several without telling.
function shown<T>(
  request: Request,
  name: string,
  parse: (input: string) => Result<T, string>,
): T | undefined {
  const cookies = request.headers.get("cookie");
  if (cookies === null) return undefined;
  const [only, ...others] = cookies
    .split(";")
    .map((pair) => pair.trim())
    .filter((pair) => pair.startsWith(`${name}=`));
  if (only === undefined || others.length > 0) return undefined;
  const parsed = parse(only.slice(name.length + 1));
  return parsed.ok ? parsed.value : undefined;
}

// The session token the request shows, if it shows one.
export function presentedToken(request: Request): SessionToken | undefined {
  return shown(request, SESSION, parseSessionToken);
}

// The prototype session token the request shows, if it shows one.
export function presentedPrototypeToken(
  request: Request,
): PrototypeSessionToken | undefined {
  return shown(request, PROTOTYPE_SESSION, parsePrototypeSessionToken);
}

// The transaction of the sign-in the request shows, if it shows one.
export function presentedSignIn(
  request: Request,
): SignInTransaction | undefined {
  return shown(request, SIGN_IN, parseSignInTransaction);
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
