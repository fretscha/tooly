# Contributing to tooly

tooly is a clean-room project: never open, copy or paraphrase the source, tests or translations of it-tools or any
other project with an incompatible licence. Only tool slugs may be reused. Contributions that derive from such code
will be rejected.

## Test-driven development

Write the failing test first, watch it fail for the expected reason, then implement. Every encode/decode pair also
needs a property-based test (fast-check). Core code is pure: time and randomness come only from the injected `Deps`.

## Running the checks

```sh
pnpm install
pnpm lint
pnpm format:check   # `pnpm format` fixes formatting
pnpm typecheck
pnpm test           # `pnpm test --project core` for one package
```

Run all of them before opening a pull request. Dependencies must have an MIT-compatible licence, and browser-side
tool code must not use the network (enforced by lint).

Commits follow conventional-commit style, for example `feat(core): add ToolError`.
