# Contributing

## Commits

Each commit and the title of each pull request follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/), by the rules of `commitlint.config.ts`, which the `commit-msg` hook and the `title` workflow apply. Squashing a pull request makes its title the commit on `main` that releases read: write it in the imperative, for the whole change.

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

Run `mise run mutate` to break the behavior automatically: a surviving mutant is a change no test catches. Every pull request has to pass it on GitHub.

## Comments

A comment says why. What the code already says, it does not say again.

- No value copied from the code.
- If a name or a type can carry it, write no comment.
- A behavior that a comment promises to a caller has a test that holds it to it. What it asks of the caller, or leaves open, needs none.

Nothing checks that a comment is true, so the less it restates, the less it can get wrong.

## Review

A pull request gets one review of the whole change, following `REVIEW.md`. When it finds something important, fix it and have the commits of the fix read, and nothing else again.

A review that finds nothing important ends it. What is only worth changing does not hold up the merge.
