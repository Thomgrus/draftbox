# AGENTS.md

Run `mise run check` before calling any work done.

When you fix a mistake or catch a bad pattern, encode the lesson at the lowest level below that can hold it. Prose is the last resort.

1. Codebase shape: types that make illegal states unrepresentable, clear module boundaries, no dead code or legacy API left to copy.
2. Static analysis: type checking, lint rules, import boundaries, dead code and unused exports.
3. Tests: observable behavior on examples, integration over unit, property-based where inputs vary.
4. Formal methods: model checking or proofs for invariants that must hold on every input.
5. Runtime: assertions, invariants, observability.
6. Feedback loop: fast, reproducible checks any agent can run.
7. Judgment: this file, skills and review, only for what nothing above can decide.
