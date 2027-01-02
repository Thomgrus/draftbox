import type { Brand } from "./brand.ts";
import { LIMITS } from "./limits.ts";
import type { Result } from "./result.ts";
import { isPlainText } from "./text.ts";

// An address that an agent proposes, for a person to check before anything is
// given to it: short enough to be read whole on a phone, and without a letter
// of another script that looks like one of these.
export type ProposedEmail = Brand<string, "ProposedEmail">;

export type Email = ProposedEmail | Brand<string, "Email">;

const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isEmail(input: string): input is Email {
  return (
    input.length <= LIMITS.emailLength &&
    EMAIL_FORMAT.test(input) &&
    isPlainText(input)
  );
}

export function parseEmail(input: string): Result<Email, "invalid-email"> {
  const email = input.trim().toLowerCase();
  return isEmail(email)
    ? { ok: true, value: email }
    : { ok: false, error: "invalid-email" };
}

const VISIBLE_ASCII = /^[\x21-\x7e]+$/;

function isProposedEmail(email: Email): email is ProposedEmail {
  return (
    email.length <= LIMITS.proposedEmailLength && VISIBLE_ASCII.test(email)
  );
}

export function parseProposedEmail(
  input: string,
): Result<ProposedEmail, "invalid-proposed-email"> {
  const email = parseEmail(input);
  return email.ok && isProposedEmail(email.value)
    ? { ok: true, value: email.value }
    : { ok: false, error: "invalid-proposed-email" };
}
