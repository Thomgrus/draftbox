import { Buffer } from "node:buffer";
import { serialize } from "hono/utils/cookie";
import type {
  CloseSession,
  ResolveSession,
} from "../../application/ports/driving.ts";
import {
  parseSignInTransaction,
  type SignInTransaction,
} from "../../application/ports/sign-in.ts";
import type { Email } from "../../domain/email.ts";
import { LIMITS } from "../../domain/limits.ts";
import {
  type PassChallenge,
  type PassVerifier,
  parsePassChallenge,
  parsePassVerifier,
} from "../../domain/pass.ts";
import { type PrototypeId, parsePrototypeId } from "../../domain/prototype.ts";
import type { Result } from "../../domain/result.ts";
import {
  type PrototypeSessionToken,
  parsePrototypeSessionToken,
  parseSessionToken,
  type SessionToken,
} from "../../domain/session.ts";
import { type PageWanted, pagePathOf } from "./page-path.ts";

// A browser takes a cookie of such a name only from the host itself, over
// an encrypted connection: no other host, a prototype's for one, can plant
// it.
const SESSION = "__Host-session";
const SIGN_IN = "__Host-sign-in";
const PROTOTYPE_SESSION = "__Host-prototype-session";
const PASS_LEAVE = "__Host-pass";
const PASS_TAKEN = "__Host-pass-taken";
const PASS_WANTED = "__Host-pass-wanted";
const PAGE_WANTED = "__Host-page-wanted";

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
const NO_SESSION_COOKIE = serialize(SESSION, "", FORGOTTEN);

// Tells the browser to forget the transaction of its sign-in.
export const NO_SIGN_IN_COOKIE = serialize(SIGN_IN, "", FORGOTTEN);

// Tells the browser to forget the pass it wanted before it signed in.
export const NO_PASS_WANTED_COOKIE = serialize(PASS_WANTED, "", FORGOTTEN);

// Tells the browser to forget the page it wanted before it signed in.
export const NO_PAGE_WANTED_COOKIE = serialize(PAGE_WANTED, "", FORGOTTEN);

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

// Tells the browser to keep its prototype session for as long as the
// session it depends on may last.
export function prototypeSessionCookie(token: PrototypeSessionToken): string {
  return serialize(PROTOTYPE_SESSION, token, {
    ...ATTRIBUTES,
    maxAge: LIMITS.sessionAge / 1000,
  });
}

// Tells the browser to forget its prototype session.
export const NO_PROTOTYPE_SESSION_COOKIE = serialize(
  PROTOTYPE_SESSION,
  "",
  FORGOTTEN,
);

// Tells the browser to keep, until it asks for the page it was going to,
// that its pass was just taken: one that then shows no prototype session
// keeps none, and another pass would change nothing.
export const PASS_TAKEN_COOKIE = serialize(PASS_TAKEN, "1", {
  ...ATTRIBUTES,
  maxAge: LIMITS.passTime / 1000,
});

// Tells the browser to forget that its pass was just taken.
export const NO_PASS_TAKEN_COOKIE = serialize(PASS_TAKEN, "", FORGOTTEN);

// What comes before the first dot of a cookie that holds two things, and
// what comes after it. Neither of the first things has a dot in it. With no
// dot, the first is empty.
function halves(input: string): [string, string] {
  const dot = input.indexOf(".");
  return [input.slice(0, Math.max(dot, 0)), input.slice(dot + 1)];
}

// What a browser keeps at the address of a prototype while it is away for
// a pass: the challenge it left with, what proves it is the one that left,
// and the address it asked for, a path and a query.
export type PassLeave = {
  readonly challenge: PassChallenge;
  readonly verifier: PassVerifier;
  readonly wanted: string;
};

// Each leave has a cookie of its own, so that two pages opened at once
// each come back to their own address.
const leaveOf = (challenge: PassChallenge) => `${PASS_LEAVE}-${challenge}`;

// A path and a query as a URL spells them: nothing that would end a header
// or start another.
const WANTED_FORMAT = /^\/[\x21-\x7e]*$/;

// Tells the browser to keep what it leaves with for as long as it may be
// away: the time to sign in, then the time to bring the pass back.
export function passLeaveCookie(leave: PassLeave): string {
  const wanted = Buffer.from(leave.wanted).toString("base64url");
  return serialize(leaveOf(leave.challenge), `${leave.verifier}.${wanted}`, {
    ...ATTRIBUTES,
    maxAge: (LIMITS.signInTime + LIMITS.passTime) / 1000,
  });
}

// Tells the browser to forget what it kept when it left with a challenge.
export function noPassLeaveCookie(challenge: PassChallenge): string {
  return serialize(leaveOf(challenge), "", FORGOTTEN);
}

// The pass someone asked the application for before they had signed in.
export type PassWanted = {
  readonly prototypeId: PrototypeId;
  readonly challenge: PassChallenge;
};

// Tells the browser to keep the pass it wanted for as long as someone may
// take to prove who they are.
export function passWantedCookie(wanted: PassWanted): string {
  return serialize(PASS_WANTED, `${wanted.prototypeId}.${wanted.challenge}`, {
    ...ATTRIBUTES,
    maxAge: LIMITS.signInTime / 1000,
  });
}

// What the value of the cookie of this name reads as, among those a Cookie
// header spells, or undefined when it spells none or several. A browser
// holds one cookie of such a name at most: several come from something
// else, which is not told which one would have counted. Hono's own reading
// keeps the first of several without telling.
function among<T>(
  cookies: string | null,
  name: string,
  read: (value: string) => T | undefined,
): T | undefined {
  if (cookies === null) return undefined;
  const [only, ...others] = cookies
    .split(";")
    .map((pair) => pair.trim())
    .filter((pair) => pair.startsWith(`${name}=`));
  if (only === undefined || others.length > 0) return undefined;
  return read(only.slice(name.length + 1));
}

// The same, among the cookies that the request shows.
function shown<T>(
  request: Request,
  name: string,
  read: (value: string) => T | undefined,
): T | undefined {
  return among(request.headers.get("cookie"), name, read);
}

// Reads a value as what it parses to, or as nothing when it does not
// parse.
function valid<T>(parse: (input: string) => Result<T, string>) {
  return (value: string) => {
    const parsed = parse(value);
    return parsed.ok ? parsed.value : undefined;
  };
}

// The session token the request shows, if it shows one.
export function presentedToken(request: Request): SessionToken | undefined {
  return shown(request, SESSION, valid(parseSessionToken));
}

// The prototype session token the request shows, if it shows one.
export function presentedPrototypeToken(
  request: Request,
): PrototypeSessionToken | undefined {
  return shown(request, PROTOTYPE_SESSION, valid(parsePrototypeSessionToken));
}

// Whether the request shows that the pass of its browser was just taken.
export function presentedPassTaken(request: Request): boolean {
  return shown(request, PASS_TAKEN, () => true) === true;
}

// What the request shows it kept when it left with a challenge, if it
// shows it.
export function presentedPassLeave(
  request: Request,
  challenge: PassChallenge,
): PassLeave | undefined {
  return shown(request, leaveOf(challenge), (value) => {
    const [first, second] = halves(value);
    const verifier = parsePassVerifier(first);
    const wanted = Buffer.from(second, "base64url").toString();
    return verifier.ok && WANTED_FORMAT.test(wanted)
      ? { challenge, verifier: verifier.value, wanted }
      : undefined;
  });
}

// The challenges of the leaves kept under some of these cookie names.
export function passLeavesAmong(names: readonly string[]): PassChallenge[] {
  return names.flatMap((name) => {
    const challenge = parsePassChallenge(name.slice(PASS_LEAVE.length + 1));
    return challenge.ok && name === leaveOf(challenge.value)
      ? [challenge.value]
      : [];
  });
}

// The pass the request shows was wanted, if it shows one.
export function presentedPassWanted(request: Request): PassWanted | undefined {
  return shown(request, PASS_WANTED, (value) => {
    const [first, second] = halves(value);
    const prototypeId = parsePrototypeId(first);
    const challenge = parsePassChallenge(second);
    return prototypeId.ok && challenge.ok
      ? { prototypeId: prototypeId.value, challenge: challenge.value }
      : undefined;
  });
}

// Tells the browser to keep the page it wanted before it signed in for as
// long as someone may take to prove who they are. What is before the page
// says that an account is to be chosen, if one is.
export function pageWantedCookie({ page, account }: PageWanted): string {
  const kept = Buffer.from(page).toString("base64url");
  return serialize(
    PAGE_WANTED,
    account === "chosen" ? `${account}.${kept}` : kept,
    { ...ATTRIBUTES, maxAge: LIMITS.signInTime / 1000 },
  );
}

// The page the request shows was wanted, if it shows one.
export function presentedPageWanted(request: Request): PageWanted | undefined {
  return shown(request, PAGE_WANTED, (value) => {
    const [first, second] = halves(value);
    const page = pagePathOf(Buffer.from(second, "base64url").toString());
    const account = first === "chosen" ? "chosen" : "any";
    return page && { page, account };
  });
}

// The transaction of the sign-in the request shows, if it shows one.
export function presentedSignIn(
  request: Request,
): SignInTransaction | undefined {
  return shown(request, SIGN_IN, valid(parseSignInTransaction));
}

// Ends the session the request shows, if it shows one, and gives what
// tells the browser to forget it. That does not require a session that
// still stands: a browser whose session is over is told all the same.
export async function signOut(
  request: Request,
  closeSession: CloseSession,
): Promise<Readonly<Record<string, string>>> {
  const token = presentedToken(request);
  if (token !== undefined) await closeSession.execute({ token });
  return {
    "set-cookie": NO_SESSION_COOKIE,
    // What this host's pages kept in the browser is not for who uses it
    // next. Not "cookies": that would reach every host of the domain this
    // one is registered under.
    "clear-site-data": '"cache", "storage"',
  };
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

// The same, for a request known by its Cookie header alone, as what
// answers on Node by itself reads it.
export async function signedInWith(
  cookies: string | undefined,
  resolveSession: ResolveSession,
): Promise<Email | undefined> {
  const token = among(cookies ?? null, SESSION, valid(parseSessionToken));
  return token === undefined ? undefined : resolveSession.execute({ token });
}
