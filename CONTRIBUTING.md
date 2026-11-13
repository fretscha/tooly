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

Run all of them before opening a pull request; [docs/ci.md](docs/ci.md) lists the checks the CI adds and how to run
them locally (`pnpm licenses:check`, `pnpm pins:check`, `pnpm dockerfile:check`). Dependencies must have an MIT-compatible licence, and browser-side
tool code must not use the network (enforced by lint).

## Adding a tool

`pnpm new-tool <slug> --category <category> [--server]` creates the skeleton of a tool; its first test fails on
purpose. [docs/adding-a-tool.md](docs/adding-a-tool.md) describes the manifest, the test-first loop and the remaining
steps. [docs/security-model.md](docs/security-model.md) lists the rules for server-side tools, and
[SECURITY.md](SECURITY.md) says how to report a vulnerability.

Commits follow conventional-commit style, for example `feat(core): add ToolError`.
