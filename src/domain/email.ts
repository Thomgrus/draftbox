import type { Brand } from "./brand.ts";
import type { Result } from "./result.ts";

export type Email = Brand<string, "Email">;

const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseEmail(input: string): Result<Email, "invalid-email"> {
  const email = input.trim().toLowerCase();
  if (!EMAIL_FORMAT.test(email)) {
    return { ok: false, error: "invalid-email" };
  }
  // biome-ignore lint/plugin/no-type-assertion: this function is the check that earns the type
  return { ok: true, value: email as Email };
}
