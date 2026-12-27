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
// Of what was thrown, only the code, the system call and the address and
// port it was at are kept, and the message its maker passes on: pg sets the
// client on the error of a connection that breaks while it waits, with its
// password and the key that cancels its queries. The system names only the
// address of the database, which is the installation's and no secret.
export class ConnectionFailure extends Error {
  readonly code: string | undefined;
  readonly syscall: string | undefined;
  readonly address: string | undefined;
  readonly port: number | undefined;
  // The same of the failure at each address, for a host that has several:
  // Node then tells the code alone of the whole.
  readonly errors: readonly ConnectionFailure[] | undefined;

  constructor(failure: unknown, message: string | undefined) {
    super(message);
    this.code = textOf(failure, "code");
    this.syscall = textOf(failure, "syscall");
    this.address = textOf(failure, "address");
    const port = fieldOf(failure, "port");
    this.port = port === undefined ? undefined : Number(port);
    this.errors =
      failure instanceof AggregateError
        ? failure.errors.map(
            (each: unknown) => new ConnectionFailure(each, systemMessage(each)),
          )
        : undefined;
  }
}

function fieldOf(failure: unknown, key: string): unknown {
  return Reflect.get(Object(failure), key);
}

function textOf(failure: unknown, key: string): string | undefined {
  const value = fieldOf(failure, key);
  return value === undefined ? undefined : String(value);
}

// The message of a failure of a system call, which Node spells with the
// call, the code, the address and the port, and nothing else: none of
// another failure, which pg may spell with a value it was given.
function systemMessage(failure: unknown): string | undefined {
  return fieldOf(failure, "syscall") === undefined
    ? undefined
    : textOf(failure, "message");
}

// What pg and its pool tell, word for word, of a connection or a query
// that failed on their side: none spells a value. Of the other messages of
// pg, some do, and the rest only tell of a misuse or of a server that
// breaks the protocol.
const PG_MESSAGES = new Set<string | undefined>([
  "timeout exceeded when trying to connect",
  "Connection terminated due to connection timeout",
  "Cannot use a pool after calling end on the pool",
  "Connection terminated unexpectedly",
  "Connection terminated",
  "timeout expired",
  "Query read timeout",
  "Client has encountered a connection error and is not queryable",
  "Client was closed and is not queryable",
  "Password must be a string",
  "The server does not support SSL connections",
  "There was an error establishing an SSL connection",
  "SASL: SCRAM-SERVER-FIRST-MESSAGE: client password must be a string",
  "SASL: SCRAM-SERVER-FIRST-MESSAGE: client password must be a non-empty string",
  "SASL: Mechanism SCRAM-SHA-256-PLUS requires a certificate",
  "SASL: SCRAM-SERVER-FINAL-MESSAGE: server signature does not match",
]);

// The message of a failure of a system call, or one of those of pg.
function causeMessage(failure: unknown): string | undefined {
  const message = textOf(failure, "message");
  return PG_MESSAGES.has(message) ? message : systemMessage(failure);
}

// A query failed before Postgres answered it, for the cause: the
// connection, most often. Drizzle spells the values of the query in its
// own message, so its error is not kept.
export class QueryFailure extends Error {
  // As Drizzle wrote it, with a placeholder for each value.
  readonly query: string;

  constructor(query: string, cause: unknown) {
    super(undefined, {
      cause: new ConnectionFailure(cause, causeMessage(cause)),
    });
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

// What guarded takes: methods that return a promise, and nothing else.
type Methods<T> = {
  readonly [K in keyof T]: (...args: never[]) => Promise<unknown>;
};

// The repository, each of whose methods fails as withoutValues tells.
export function guarded<T extends Methods<T>>(repository: T): T {
  // Methods<T> holds what each entry is, which Object.entries cannot carry.
  const members: object = repository;
  const methods = Object.entries(members).map(([name, method]) => [
    name,
    async (...args: unknown[]) => {
      try {
        return await method(...args);
      } catch (error) {
        throw withoutValues(error);
      }
    },
  ]);
  return { ...repository, ...Object.fromEntries(methods) };
}

// What pg threw outside a query of Drizzle, as it leaves this adapter: a
// refusal of Postgres, or else a failure of the connection, whose message
// pg spelled with no value of a query, as it was given none.
export function pgFailure(error: unknown): Error {
  const refusal = [...held(error)].find(isRefusal);
  return refusal === undefined
    ? new ConnectionFailure(error, textOf(error, "message"))
    : new PostgresRefusal(refusal, undefined);
}
