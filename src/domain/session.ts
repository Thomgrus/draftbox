import type { Brand } from "./brand.ts";
import type { Email } from "./email.ts";
import { LIMITS } from "./limits.ts";
import type { PrototypeId } from "./prototype.ts";
import type { Result } from "./result.ts";

// What a browser holds to prove a session: 32 random bytes, in base64url.
export type SessionToken = Brand<string, "SessionToken">;

const SESSION_TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;

function isSessionToken(input: string): input is SessionToken {
  return SESSION_TOKEN_FORMAT.test(input);
}

export function parseSessionToken(
  input: string,
): Result<SessionToken, "invalid-session-token"> {
  return isSessionToken(input)
    ? { ok: true, value: input }
    : { ok: false, error: "invalid-session-token" };
}

// What storage knows a session by: the SHA-256 of its token, in lowercase
// hexadecimal. Who reads the storage learns no token.
export type SessionId = Brand<string, "SessionId">;

const SESSION_ID_FORMAT = /^[0-9a-f]{64}$/;

function isSessionId(input: string): input is SessionId {
  return SESSION_ID_FORMAT.test(input);
}

export function parseSessionId(
  input: string,
): Result<SessionId, "invalid-session-id"> {
  return isSessionId(input)
    ? { ok: true, value: input }
    : { ok: false, error: "invalid-session-id" };
}

// Someone who signed in, for as long as their browser keeps coming back.
export type Session = {
  readonly email: Email;
  readonly openedAt: Date;
  readonly lastSeenAt: Date;
};

// A session at the address of one prototype, where a browser does not show
// what it holds for the application. It stands for who holds the session
// it depends on, for as long as that one lasts and for that prototype
// alone.
export type PrototypeSession = {
  readonly sessionId: SessionId;
  readonly prototypeId: PrototypeId;
};

export function openSession(email: Email, now: Date): Session {
  return { email, openedAt: now, lastSeenAt: now };
}

// The latest instants a session can have been opened at and last seen at
// and be over at now.
export function deadSince(now: Date): {
  readonly openedAt: Date;
  readonly lastSeenAt: Date;
} {
  return {
    openedAt: new Date(now.getTime() - LIMITS.sessionAge),
    lastSeenAt: new Date(now.getTime() - LIMITS.sessionIdleTime),
  };
}

export function isLive(session: Session, now: Date): boolean {
  const dead = deadSince(now);
  return (
    session.openedAt > dead.openedAt && session.lastSeenAt > dead.lastSeenAt
  );
}

// A page asks for many files at once. Writing down each of these sightings
// would cost a write per file and tell nothing more.
const SIGHTING_PRECISION = 60 * 1000;

// The latest instant a session can have been last seen at for a sighting at
// now to be worth writing down.
export function staleSince(now: Date): Date {
  return new Date(now.getTime() - SIGHTING_PRECISION);
}
