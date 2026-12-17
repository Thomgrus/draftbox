import type { Brand } from "./brand.ts";
import type { Result } from "./result.ts";

export type Email = Brand<string, "Email">;

const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseEmail(input: string): Result<Email, "invalid-email"> {
  const email = input.trim().toLowerCase();
  return EMAIL_FORMAT.test(email)
    ? { ok: true, value: email as Email }
    : { ok: false, error: "invalid-email" };
}
