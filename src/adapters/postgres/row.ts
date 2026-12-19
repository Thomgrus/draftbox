import type { Pool, PoolClient } from "pg";
import type { Result } from "../../domain/result.ts";

// What the database holds is not what this code expects: a column of another
// type, or a value the domain rejects.
export class StoredDataError extends Error {}

export type Row = Readonly<Record<string, unknown>>;

export async function rows(
  database: Pool | PoolClient,
  sql: string,
  values: readonly unknown[],
): Promise<readonly Row[]> {
  const result = await database.query<Row>(sql, [...values]);
  return result.rows;
}

export function text(row: Row, column: string): string {
  const value = row[column];
  if (typeof value !== "string") throw new StoredDataError(column);
  return value;
}

export function integer(row: Row, column: string): number {
  const value = row[column];
  if (typeof value !== "number") throw new StoredDataError(column);
  return value;
}

export function date(row: Row, column: string): Date {
  const value = row[column];
  if (!(value instanceof Date)) throw new StoredDataError(column);
  return value;
}

// A stored value goes through the same parse function as one that comes in:
// the database is a boundary like any other.
export function stored<T>(parsed: Result<T, string>): T {
  if (!parsed.ok) throw new StoredDataError(parsed.error);
  return parsed.value;
}
