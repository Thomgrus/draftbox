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

Run `mise run mutate` to break the behavior automatically: a surviving mutant is a change no test catches. It is slow, so `mise run check` leaves it out.

The pre-push hook runs `mise run mutate` and blocks the push if any mutant survives.
