import type { Brand } from "../../domain/brand.ts";
import type { Result } from "../../domain/result.ts";

// Where the database is and how to get in, as a postgres URL spells it. It
// holds a password: nothing prints it.
export type DatabaseUrl = Brand<string, "DatabaseUrl">;

const SCHEMES = ["postgres:", "postgresql:"];

function isDatabaseUrl(input: string): input is DatabaseUrl {
  return URL.canParse(input) && SCHEMES.includes(new URL(input).protocol);
}

export type DatabaseUrlError = "missing-database-url" | "invalid-database-url";

export function parseDatabaseUrl(
  input: string | undefined,
): Result<DatabaseUrl, DatabaseUrlError> {
  if (input === undefined) {
    return { ok: false, error: "missing-database-url" };
  }
  return isDatabaseUrl(input)
    ? { ok: true, value: input }
    : { ok: false, error: "invalid-database-url" };
}
