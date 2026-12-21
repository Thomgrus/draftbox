import type { Result } from "../../domain/result.ts";

// What was drawn has not the format the domain asks for.
export class InvalidDrawError extends Error {}

export function drawn<T>(parsed: Result<T, string>): T {
  if (!parsed.ok) throw new InvalidDrawError(parsed.error);
  return parsed.value;
}
