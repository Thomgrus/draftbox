import type { Result } from "../src/domain/result.ts";

export function unwrap<T>(result: Result<T, string>): T {
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

// What is there, or a failure of the test that expected it.
export function present<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("nothing where a value was due");
  return value;
}
