# Contributing

## Tests

Tests come third: types and lint come first. If a type, a lint rule or an import rule can catch it, don't write a test.

A test checks what a caller can observe:

- return values
- errors, by type, not by message
- state read back through the public interface
- effects on external services

Never private helpers, internal call order or intermediate data.

Keep a test only if it passes both checks:

- **Break the behavior.** The test fails.
- **Change the internals, keep every result.** The test still passes.

Derive expected values from the requirement, never from the code under test. Pair every "this never happens" with a case where it does.

Run `mise run mutate` to break the behavior automatically: a surviving mutant is a change no test catches. It is slow, so `mise run check` leaves it out and the pre-push hook runs it instead.

## Queries

A query is written in a `.sql` file next to the repository that runs it, never as a string in TypeScript. `node db/query-types.ts` asks a Postgres that has the schema of `db/migrations` what each query takes and returns, and writes the types in a `.queries.ts` file next to it. Check that file in, and never edit it.

`mise run check` regenerates these files and fails when that changed one. A query that names a column the schema does not have fails there too.
