# draftbox
Private sharing of website prototypes and drafts, grouped in spaces, with Google OAuth access.

## Checks

```sh
mise install
mise run check
```

`check` runs `lint` (Biome), `typecheck` (tsc) and `test` (Vitest, including the architecture tests).

## Layers

- `src/domain`: types and rules. Imports only `src/domain`, no packages.
- `src/application`: ports and, later, use cases. Imports only `src/domain` and `src/application`, no packages.
- `src/adapters`: implementations of the ports. Only `src/composition`, the composition root, imports them.
- No import cycles.

`tests/architecture` enforces these rules with ArchUnitTS. Each rule also runs against
`tests/fixtures/architecture`, so a rule that stops catching its violation fails the suite.
