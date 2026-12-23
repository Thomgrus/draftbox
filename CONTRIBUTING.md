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

Run `mise run mutate` to break the behavior automatically: a surviving mutant is a change no test catches. It is slow, so `mise run check` leaves it out. The pre-push hook runs `mise run mutate:incremental`, which tests again only the mutants that a change since the last run can have touched: it misses a change to a helper that tests share, so it is a quick warning, not the proof.

Every pull request runs the check and every mutant again on GitHub: that run is the proof, and it does not depend on the hooks of one clone.

## Comments

A comment says why. What the code already says, it does not say again.

- No value copied from the code.
- If a name or a type can carry it, write no comment.
- A behavior that a comment promises to a caller has a test that holds it to it. What it asks of the caller, or leaves open, needs none.

Nothing checks that a comment is true, so the less it restates, the less it can get wrong.
