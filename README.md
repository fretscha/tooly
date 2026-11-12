# tooly

A collection of developer utilities (encoders, ID generators, JWT, formatters and more) available as a web UI, an
HTTP API and a CLI. Written from scratch in TypeScript and released under the MIT licence.

Tools run in your browser by default: no data leaves the page, and the web app makes no third-party requests. The
HTTP API is disabled unless you opt in with `API_ENABLED=true`.

## Quick start

Requires Node.js 24 or newer and pnpm.

```sh
pnpm install
pnpm test        # unit and property tests
pnpm lint        # ESLint (typescript-eslint strictTypeChecked)
pnpm typecheck
pnpm build
```

## Layout

- `packages/core` - pure tool logic, no DOM, network, clock or randomness.
- `packages/tools` - tool definitions and registry shared by every front end.

More packages (CLI, server, web app) are added as the project grows.

## Licence

MIT, see [LICENSE](LICENSE).
