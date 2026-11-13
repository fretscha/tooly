# Adding a tool

A tool is one manifest, split in two files: the spec (`schema.ts`: schemas and metadata) and the implementation
(`tool.ts`: the spec plus a `run` function per mode). From them the project derives the web UI's tabs, the HTTP API
route and OpenAPI entry, and the CLI command. You write the logic as a pure function, describe it in the spec, attach
it in the implementation, and give the tool a UI.

Read [CONTRIBUTING.md](../CONTRIBUTING.md) first. Two rules apply to everything below:

- **Clean room.** Never open, copy or paraphrase the source, tests, documentation or translations of it-tools or any
  other project with an incompatible licence. Only tool slugs may be reused. Work from the behaviour you want and
  from public standards.
- **Test first.** Write a failing test, watch it fail for the right reason, then implement.

## 1. Generate the skeleton

```sh
pnpm new-tool <slug> --category <category> [--server]
```

- `<slug>` is kebab-case (`url-parser`), at most 40 characters. It must not be an existing tool, an existing alias or
  a reserved name (`api`, `internal`, `de`, `en`, `config`, `404`, `index`, `_astro`, `healthz`). The identifier
  derived from the slug (`decode-text` becomes `decodeText`) must also be usable: not a JavaScript reserved word
  (`case`, `new`, ...), not a name the core index already exports, and not a name the generated files bind (`v`,
  `text`, `defineTool`, ...). The generator refuses such a slug with a message naming the clash.
- `--category` is one of `data-formats`, `encode`, `crypto`, `ids`, `network`, `text`, `time`, `numbers`, `web`,
  `devops`, `validate` (the list lives in `packages/tools/src/contract.ts`).
- `--server` makes the tool run on the server (see "Browser or server" below). Without it the tool runs in the
  browser.

The generator checks everything first and writes nothing if anything is wrong (bad slug, collision, a missing anchor in
an index file). If a write fails half way, it removes what it created and restores the edited files. It never
overwrites. It creates:

| File | What it is |
| --- | --- |
| `packages/core/src/<slug>/<slug>.ts` | The logic: a pure function. |
| `packages/core/src/<slug>/<slug>.test.ts` | Its test. **Fails on purpose** ("replace me"). |
| `packages/tools/src/tools/<slug>/schema.ts` | The spec: schemas and metadata, no implementation. |
| `packages/tools/src/tools/<slug>/tool.ts` | The manifest: the spec with a `run` function per mode. |
| `packages/tools/src/tools/<slug>/tool.test.ts` | Checks the manifest and runs every example. |
| `apps/web/src/tools/<slug>/UI.svelte` | The web UI. |
| `apps/web/src/tools/<slug>/UI.test.ts` | A first UI test. |

and it adds the tool to `packages/core/src/index.ts`, `packages/tools/src/index.ts` and
`apps/web/src/tools/index.ts`, for a browser tool also to `apps/web/src/tools/specs.ts` (the spec loaders) and
`apps/web/src/lib/browserModes.ts` (the worker's implementation loaders), and the keys `tool_<slug>_name`, `tool_<slug>_description` and `tool_<slug>_mode_run`
(plus `_server_note` and `_submit` with `--server`) to `apps/web/messages/en.json` and `de.json`. The German texts
start with `[TODO de]` so they are easy to find and cannot be mistaken for a translation.

The generated tool is a placeholder (one `run` mode that echoes its text). Rename the mode, replace the schema and
write the real logic as described below.

## 2. The finishing steps the generator cannot do

1. **Make the core test real.** Replace the "replace me" test with the first behaviour you want (see "The TDD loop").
   `pnpm test` stays red until you do; that is deliberate, so an untested tool cannot be merged.
2. **Add an end-to-end driver.** The smoke test of `tests/e2e` fails when a tool in the registry has no entry in
   `tests/e2e/drivers.ts`. A driver fills the tool's UI from the mode's `example` and returns the element that must
   show output:

   ```ts
   'url-parser': async ({ page, example }) => {
     await page.getByLabel('Input', { exact: true }).fill(text(example['text']));
     return page.getByLabel('Output', { exact: true });
   },
   ```

   Labels are English. The generator does not edit e2e files; add the entry yourself.
3. **Refresh the OpenAPI snapshot:** `pnpm openapi:write`. A test fails while `apps/server/openapi.snapshot.json`
   differs from the generated document.
4. **Translate.** Replace every `[TODO de]` text in `apps/web/messages/de.json`. Message keys are snake_case
   identifiers: hyphens in the slug become underscores (`tool_url_parser_name`). After editing the catalogues, run
   `pnpm --filter @tooly/web paraglide` (`pnpm typecheck` does it too) so the compiled messages know the new keys;
   lint and the UI tests read them.
5. **Run everything:** `pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build`.

## 3. The TDD loop

1. Write one failing test in `packages/core/src/<slug>/<slug>.test.ts` for one behaviour, with the example input and
   the exact output you expect.
2. Run it (`pnpm test --project core`) and read the failure. It must fail because the behaviour is missing, not
   because of a typo.
3. Write the least code that passes. Run it again.
4. Repeat for the next behaviour: edge cases, empty input, limits, invalid input (a `ToolError`, below).
5. For every encode/decode pair add a property-based test with fast-check (`decode(encode(x))` equals `x`).
6. Only then wire the manifest and the UI, again with their tests (`tool.test.ts` runs each mode's `example` through
   the schema, the mode and the output schema; `UI.test.ts` drives the UI).

Core code is pure. No DOM, no network, and no `Date.now()`, `Math.random()` or `crypto.getRandomValues()`: time and
randomness arrive through the `Deps` argument of `run`, which tests replace with `createFixedDeps()` for
reproducible results. Lint enforces three of these rules: no `Math.random`, no `Date.now`, and no network use
(`fetch`, XHR, WebSocket, EventSource, `sendBeacon`). The rest is convention checked in review: no DOM and no
`crypto.getRandomValues` in core.

Bad user input is a `ToolError` with a stable, kebab-case `code` and, when it concerns a field, the field name:

```ts
throw new ToolError('invalid-base64', 'The input is not valid base64.', { field: 'text' });
```

The `code` is part of the public API (it appears in the 422 response and the CLI error), so choose it with care and do
not change it later. Never throw a bare `Error` for something a user can cause.

## 4. The manifest

The manifest lives in two files, so the browser's main thread can load a tool's schemas without its libraries:

- `schema.ts` exports the spec. `defineToolSpec` takes the tool; each entry of `modes` is a `defineModeSpec`, also
  exported by name (`runModeSpec` for the generated `run` mode). It holds every field below except `run`. It may
  import types from `@tooly/core` but no value (lint enforces it): a constant the schema needs, such as an allowed
  list, lives in the schema file.
- `tool.ts` exports `<ident>Tool = implementTool(spec, [withRun(modeSpec, run), ...])`. `implementTool` throws
  unless the modes carry exactly the spec's mode ids, in the spec's order. The server, the CLI, the worker and the
  tests use this manifest; the web UI imports the spec (`@tooly/tools/specs/<slug>`), never `tool.ts` or core.

| Tool field | Meaning |
| --- | --- |
| `slug` | Kebab-case id; the URL (`/<slug>`), the API path segment and the CLI command. Never change it after release. |
| `name`, `description` | English text, used as a fallback; the UI uses the Paraglide messages. |
| `category` | One of the categories above. |
| `keywords` | Words the search should find the tool by. |
| `aliases` | Extra slugs that redirect to a mode with preset parameters: `{ slug, mode, params? }`. An alias must not collide with a tool slug or another alias. |
| `modes` | The operations. Mode ids are kebab-case and unique within the tool. |

| Mode field | Meaning |
| --- | --- |
| `id`, `title` | The id is part of the API path and the CLI command; the title is the English tab label. |
| `input` | A valibot object schema. It is validated in the browser, on the server and in the CLI, and it drives the API documentation and the CLI flags. Bound every string and number (`v.maxLength`, `v.maxValue`). |
| `output` | A valibot schema of the result. |
| `run(input, deps)` | In `tool.ts` (`withRun`). Receives the parsed input and `Deps`; returns the output or a promise of it. |
| `example` | A raw input that passes `input`. It feeds the docs, the "Use via API" panel and the contract tests, and registry validation rejects a manifest whose example does not parse. Use harmless sample data only. |
| `runsOn` | `'browser'` or `'server'`. |
| `api` | Default `true`. See "When a mode may be `api: false`". |
| `heavy` | On the server, run the mode in the worker thread pool, so a large input cannot block other requests (it also gets the per-caller heavy cap). Set it when a call can take noticeable time (hundreds of milliseconds) on a large input. Browser modes already run in a Web Worker. A mode cannot be both `heavy` and `runsOn: 'server'`. |
| `secret` | The input or output is secret. See below. |
| `binary` | Names the `Uint8Array` fields (`{ input: 'data' }`, `{ output: { field, mimeField } }`) so the UI, the API and the CLI treat them as files. Use `bytes()` from `contract.ts` as their schema; it is the only schema allowed for binary fields. |
| `urlFields` | Fields written to the page URL, so a state can be shared. |
| `persistFields` | Fields remembered in browser storage between visits. |

### Browser or server

Run in the browser unless you must not. A browser tool never sends input anywhere, which is the project's main
promise. Choose `runsOn: 'server'` only when the browser cannot do the job (it needs raw network access, such as DNS)
and tell the user in the UI: server tools show a badge and a note that the input is sent to the server.

Server tools exist only when the operator enables `SERVER_TOOLS`. Rules for them:

- The UI must not import the spec, the manifest or `@tooly/core` (the implementation would end up in the browser
  bundle). It
  reads what it needs from `tool.serverModes`, the metadata the page build passes in, and calls the server through
  `runMode`. Copy the structure of `apps/web/src/tools/dns-lookup/UI.svelte`; the generated UI for `--server` already
  has it.
- Any network access, to a host the caller names, must go through the guarded connect helpers in
  `apps/server/src/netguard/`, never `fetch`, `net` or `tls` directly. See [security-model.md](security-model.md).
- Do not log inputs or outputs.

### When a mode may be `api: false`

Every mode is exposed over HTTP by default, and that is the right choice almost always. `api: false` removes the mode
from the API, the OpenAPI document and the "Use via API" panel, and the route answers 404. The mode stays in the
manifest, so the web UI still shows it. Use it only when:

- the mode's input or output has no JSON or binary form (the JSON Schema derivation behind the OpenAPI document throws
  for a schema it cannot describe, such as a custom class or a function), or
- exposing the mode remotely would be wrong, for example because it only makes sense on the user's own machine.

Say why in a comment next to the flag. "It is not useful over HTTP" is not enough; an API client may well want it.

### `secret` modes

Mark a mode `secret: true` when its input or output is a credential: a signing key, a password, a token that grants
access. Then:

- API responses are `Cache-Control: no-store`.
- The mode must not declare `urlFields` or `persistFields`; registry validation fails the build if it does. The values
  never reach the page URL or browser storage.
- The server drops error messages of this mode from its logs.

Do not mark ordinary data `secret`: it removes shareable links and remembered settings for no gain.

### `urlFields` and `persistFields`

- Only list fields whose values are short, harmless to share and useful to restore: a codec choice, an indent width,
  a record type. Not the user's pasted text, not files, not keys.
- Values longer than 200 characters are never put in the URL, and defaults are left out of it.
- URL parameters and stored values arrive as strings and are re-validated against the field's own schema; a bad value
  is dropped without affecting the others.
- On a server tool, `urlFields` are read by the UI from the build-time metadata. Do not list a field there that
  could carry something you would not want in a browser history.

## 5. The UI

Compose the UI from the shared components in `apps/web/src/components` (`ToolFrame`, `TextInput`, `OutputPane`,
`SelectField`, `ApiExample`, `ToolErrorBanner`, ...). They handle labels, the live region for screen readers, copy and
download, outdated-output markers and layout. All visible text comes from Paraglide messages (`m.some_key({}, { locale })`)
in both `en.json` and `de.json`; shared words such as "Input" and "Output" already exist as `ui_*` keys. Tool UI code
may not use the network (lint forbids `fetch` and friends; only the shared helper behind `runMode` may talk to the
server) and may not touch browser storage directly (use the session helpers).

## 6. Dependencies

Prefer a well-maintained package to writing your own, and ask before adding one. A dependency must have an
MIT-compatible licence: MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, 0BSD, CC0-1.0, BlueOak-1.0.0 or Unlicense.
Pin it to an exact version. The package manager refuses versions that are less than a day old; never work around that
with `minimumReleaseAgeExclude`. Browser tool code must not pull in anything that makes network requests.

## 7. Before you open the pull request

- `pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build` all pass.
- No "replace me" text, no `[TODO de]` text and no "TODO: describe" text is left.
- The e2e driver exists. If a browser is available, run `pnpm e2e` (set `E2E_BROWSER_EXECUTABLE` to a Chromium-based
  browser if Playwright's own cannot be downloaded).
- You tick the box in the pull request template: "I did not copy code, tests or text from it-tools".
