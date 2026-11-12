## What and why

<!-- What does this change, and why? Link the issue if there is one. -->

## Checklist

- [ ] I did not copy code, tests or text from it-tools
- [ ] I wrote the failing test first and saw it fail for the expected reason
- [ ] `pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build` pass
- [ ] New tool: I added the e2e driver in `tests/e2e/drivers.ts`, the English and German messages, and ran `pnpm openapi:write`
- [ ] New dependency: it has an MIT-compatible licence, is pinned to an exact version, and I asked before adding it
- [ ] Server tool or network access: it uses the guarded connect helpers in `apps/server/src/netguard/` and logs no input or output
