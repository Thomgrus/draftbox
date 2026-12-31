import type { Result } from "../../domain/result.ts";

// What the database holds is a value the domain rejects.
export class StoredDataError extends Error {}

// A stored value is parsed as one that comes in is: the database is a
// boundary like any other.
export function stored<T>(parsed: Result<T, string>): T {
  if (!parsed.ok) throw new StoredDataError(parsed.error);
  return parsed.value;
}
