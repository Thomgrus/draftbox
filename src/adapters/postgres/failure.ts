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

// The connection to Postgres failed, or pg did before Postgres answered.
// Of what was thrown, only the message, the code, the system call and the
// address and port it was at are kept: pg sets the client on the error of
// a connection that breaks while it waits, with its password and the key
// that cancels its queries. pg spells no value of a query in its own
// messages, and the system only the address of the database, which is the
// installation's and no secret.
export class ConnectionFailure extends Error {
  readonly code: string | undefined;
  readonly syscall: string | undefined;
  readonly address: string | undefined;
  readonly port: number | undefined;

  constructor(failure: unknown) {
    super(textOf(failure, "message"));
    this.code = textOf(failure, "code");
    this.syscall = textOf(failure, "syscall");
    this.address = textOf(failure, "address");
    const port = fieldOf(failure, "port");
    this.port = port === undefined ? undefined : Number(port);
  }
}

function fieldOf(failure: unknown, key: string): unknown {
  return Reflect.get(Object(failure), key);
}

function textOf(failure: unknown, key: string): string | undefined {
  const value = fieldOf(failure, key);
  return value === undefined ? undefined : String(value);
}

// A query failed before Postgres answered it, for the cause: the
// connection, most often. Drizzle spells the values of the query in its
// own message, so its error is not kept.
export class QueryFailure extends Error {
  // As Drizzle wrote it, with a placeholder for each value.
  readonly query: string;

  constructor(query: string, cause: unknown) {
    super(undefined, { cause: new ConnectionFailure(cause) });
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

const isRefusal = (each: Error) => each instanceof DatabaseError;

// What a failure of the database becomes as it leaves a repository: none
// of the values of the query or of the rows, wherever the error of Postgres
// or of Drizzle sits in what was thrown. Anything else is left as it is.
export function withoutValues(error: unknown): unknown {
  const all = [...held(error)];
  const refusal = all.find(isRefusal);
  const query = all.find((each) => each instanceof DrizzleQueryError);
  if (refusal !== undefined) return new PostgresRefusal(refusal, query?.query);
  if (query !== undefined) return new QueryFailure(query.query, query.cause);
  return error;
}

// What pg threw outside a query of Drizzle, as it leaves this adapter: a
// refusal of Postgres, or else a failure of the connection.
export function pgFailure(error: unknown): Error {
  const refusal = [...held(error)].find(isRefusal);
  return refusal === undefined
    ? new ConnectionFailure(error)
    : new PostgresRefusal(refusal, undefined);
}
