# draftbox
Private sharing of website prototypes and drafts, grouped in spaces, with Google OAuth access.

## Checks

```sh
mise install
mise run check
```

`check` runs `lint` (Biome, dependency-cruiser, knip), `typecheck` (tsc) and `test` (Vitest).

## Layers

- `src/domain`: types and rules. Imports only `src/domain`, no packages or Node built-ins.
- `src/application`: ports and, later, use cases. Imports only `src/domain` and `src/application`, no packages or Node built-ins.
- `src/adapters`: implementations of the ports. Only `src/composition`, the composition root, imports them.
- No import cycles.

`.dependency-cruiser.mjs` enforces these rules on static, type-only and dynamic imports and on
re-exports; `mise run lint` runs it on `src`. `tests/architecture` runs the same rules against
`tests/fixtures/architecture`, so a rule that stops catching its violation fails the suite, and
checks that `src/domain` and `src/application` are not empty.
