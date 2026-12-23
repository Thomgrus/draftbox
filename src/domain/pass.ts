import type { Brand } from "./brand.ts";
import { LIMITS } from "./limits.ts";
import type { PrototypeId } from "./prototype.ts";
import type { Result } from "./result.ts";
import type { SessionId } from "./session.ts";

const SECRET_FORMAT = /^[A-Za-z0-9_-]{43}$/;
const DIGEST_FORMAT = /^[0-9a-f]{64}$/;

// What a browser keeps at the address of a prototype while it goes to the
// application for a pass: 32 random bytes, in base64url. Only the browser
// that left can use the pass.
export type PassVerifier = Brand<string, "PassVerifier">;

function isPassVerifier(input: string): input is PassVerifier {
  return SECRET_FORMAT.test(input);
}

export function parsePassVerifier(
  input: string,
): Result<PassVerifier, "invalid-pass-verifier"> {
  return isPassVerifier(input)
    ? { ok: true, value: input }
    : { ok: false, error: "invalid-pass-verifier" };
}

// What the application is told of a verifier: its SHA-256, in lowercase
// hexadecimal. Who reads it on the way learns no verifier.
export type PassChallenge = Brand<string, "PassChallenge">;

function isPassChallenge(input: string): input is PassChallenge {
  return DIGEST_FORMAT.test(input);
}

export function parsePassChallenge(
  input: string,
): Result<PassChallenge, "invalid-pass-challenge"> {
  return isPassChallenge(input)
    ? { ok: true, value: input }
    : { ok: false, error: "invalid-pass-challenge" };
}

// What a browser brings back from the application to the address of a
// prototype, and can be used once: 32 random bytes, in base64url.
export type PassTicket = Brand<string, "PassTicket">;

function isPassTicket(input: string): input is PassTicket {
  return SECRET_FORMAT.test(input);
}

export function parsePassTicket(
  input: string,
): Result<PassTicket, "invalid-pass-ticket"> {
  return isPassTicket(input)
    ? { ok: true, value: input }
    : { ok: false, error: "invalid-pass-ticket" };
}

// What storage knows a pass by: the SHA-256 of its ticket.
export type PassId = Brand<string, "PassId">;

function isPassId(input: string): input is PassId {
  return DIGEST_FORMAT.test(input);
}

export function parsePassId(input: string): Result<PassId, "invalid-pass-id"> {
  return isPassId(input)
    ? { ok: true, value: input }
    : { ok: false, error: "invalid-pass-id" };
}

// The word of the application that whoever holds a session came from the
// address of one prototype, for the browser that knows what the challenge
// was made from. It says nothing of whether they may view the prototype.
export type Pass = {
  readonly sessionId: SessionId;
  readonly prototypeId: PrototypeId;
  readonly challenge: PassChallenge;
  readonly issuedAt: Date;
};

// The latest instant a pass can have been issued at and be of no use at
// now.
export function expiredSince(now: Date): Date {
  return new Date(now.getTime() - LIMITS.passTime);
}

export function isFresh(pass: Pass, now: Date): boolean {
  return pass.issuedAt > expiredSince(now);
}
