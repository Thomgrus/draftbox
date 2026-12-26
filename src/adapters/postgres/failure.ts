import { DrizzleQueryError } from "drizzle-orm";
import { DatabaseError } from "pg";

// Postgres refused a query or a connection. Of what it answered, only what
// names the error and where it arose is kept: it spells values of the
// query or of a row in the message of some errors, in their detail, and
// in where they arose.
export class PostgresRefusal extends Error {
  readonly severity: string | undefined;
  readonly code: string | undefined;
  readonly schema: string | undefined;
  readonly table: string | undefined;
  readonly column: string | undefined;
  readonly dataType: string | undefined;
  readonly constraint: string | undefined;
  readonly routine: string | undefined;
  // As Drizzle wrote it, with a placeholder for each value.
  readonly query: string | undefined;

  constructor(refusal: DatabaseError, query: string | undefined) {
    super(refusal.code);
    this.severity = refusal.severity;
    this.code = refusal.code;
    this.schema = refusal.schema;
    this.table = refusal.table;
    this.column = refusal.column;
    this.dataType = refusal.dataType;
    this.constraint = refusal.constraint;
    this.routine = refusal.routine;
    this.query = query;
  }
}

// A query failed before Postgres answered it, for the cause: the
// connection, most often. Drizzle spells the values of the query in its
// own message, so its error is not kept.
export class QueryFailure extends Error {
  // As Drizzle wrote it, with a placeholder for each value.
  readonly query: string;

  constructor(query: string, cause: unknown) {
    super(undefined, { cause });
    this.query = query;
  }
}

// The error, its cause and the errors that an AggregateError gathers, and
// theirs, in that order, each once.
function* held(error: unknown, seen = new Set<unknown>()): Generator<Error> {
  if (!(error instanceof Error) || seen.has(error)) return;
  seen.add(error);
  yield error;
  yield* held(error.cause, seen);
  if (error instanceof AggregateError) {
    for (const each of error.errors) yield* held(each, seen);
  }
}

// What a failure of the database becomes as it leaves this adapter: none
// of the values of the query or of the rows, wherever the error of Postgres
// or of Drizzle sits in what was thrown. Anything else is left as it is.
export function withoutValues(error: unknown): unknown {
  const all = [...held(error)];
  const refusal = all.find((each) => each instanceof DatabaseError);
  // The innermost, whose cause, which is kept, holds no other.
  const query = all.findLast((each) => each instanceof DrizzleQueryError);
  if (refusal !== undefined) return new PostgresRefusal(refusal, query?.query);
  if (query !== undefined) return new QueryFailure(query.query, query.cause);
  return error;
}
