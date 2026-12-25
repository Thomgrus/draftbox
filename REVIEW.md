# Review

## Important

- **A wrong answer.** An input or a state the change gets wrong, named.
- **Something a caller should not be able to do.** An access, a redirect, a header, a cookie.
- **A test that would pass with the behavior broken.**
- **An exclusion.** A rule switched off, a file left out of a check, a mutant ignored, unless it says why nothing else would do.

## Worth changing

- **A check placed too high.** Prose for what a test can hold, a test for what a type can exclude.
- **A wheel made again.** Code written here for what a dependency, the platform or a tool of the repository already does.
- **Dead code, and comments the code does not back.**

## Skip

- Formatting, import order and unused code: Biome and knip fail the checks on them.
- `pnpm-lock.yaml`, `mise.lock` and `db/drizzle`: they are generated.

## Evidence

A finding names the file and the line, the level of `AGENTS.md` that should have caught it, and whether it was seen in the code, shown by running something, or inferred.

## Scope

The first review reads the whole change. A review after corrections reads only the commits added since.
