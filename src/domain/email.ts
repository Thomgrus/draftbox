import type { Brand } from "./brand.ts";
import { LIMITS } from "./limits.ts";
import type { Result } from "./result.ts";
import { isPlainText } from "./text.ts";

export type Email = Brand<string, "Email">;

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
