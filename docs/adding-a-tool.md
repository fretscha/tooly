# Adding a tool

A tool is one manifest, split in two files: the spec (`schema.ts`: schemas and metadata) and the implementation
(`tool.ts`: the spec plus a `run` function per mode). From them the project derives the web UI, the HTTP API route and
OpenAPI entry, and the CLI command. You write the logic as a pure function, describe it in the spec and attach it in
the implementation. Most tools need no UI code: the generic form UI renders them from their schemas (see "5. The UI").

Read [CONTRIBUTING.md](../CONTRIBUTING.md) first. Two rules apply to everything below:

- **Clean room.** Never open, copy or paraphrase the source, tests, documentation or translations of it-tools or any
  other project with an incompatible licence. Only tool slugs may be reused. Work from the behaviour you want and
  from public standards.
- **Test first.** Write a failing test, watch it fail for the right reason, then implement.

## 1. Generate the skeleton

```sh
pnpm new-tool <slug> --category <category> [--server] [--ui custom]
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
- `--ui custom` gives the tool a UI of its own (`UI.svelte`). Without it the tool renders through the generic form UI;
  see "5. The UI" for when a custom UI is worth it.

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
| `apps/web/src/tools/<slug>/UI.svelte` | The web UI (`--ui custom` only). |
| `apps/web/src/tools/<slug>/UI.test.ts` | A first UI test (`--ui custom` only). |

and it adds the tool to `packages/core/src/index.ts` and `packages/tools/src/index.ts`, for a browser tool also to
`apps/web/src/tools/specs.ts` (the spec loaders) and `apps/web/src/lib/browserModes.ts` (the worker's implementation
loaders), with `--ui custom` also to `TOOL_UIS` in `apps/web/src/tools/index.ts`, and these keys to
`apps/web/messages/en.json` and `de.json`:

- always `tool_<slug>_name`, `tool_<slug>_description` and `tool_<slug>_mode_run`;
- for the form UI, the labels of the placeholder mode: `tool_<slug>_field_text` and `tool_<slug>_out_text`;
- with `--ui custom --server`, also `_server_note` and `_submit`, which the generated server UI uses.

The German texts start with `[TODO de]` so they are easy to find and cannot be mistaken for a translation.

The generated tool is a placeholder (one `run` mode that echoes its text). Rename the mode, replace the schema and
write the real logic as described below.

The generator names things after the slug: the core folder and file, the identifier (`decode-text` becomes
`decodeText`, with `decodeTextSpec` and `decodeTextTool`) and the message keys. The tools built so far depart from that
where the slug is a poor fit, and that is fine; only the registrations must stay consistent:

- Core code is grouped by what it does, not by slug: `sql-format` lives in `packages/core/src/sql/`, and `format` has
  one file per format (`json.ts`, `yaml.ts`, `toml.ts`, `xml.ts`, `csv.ts`) next to `format.ts`, which dispatches.
  `diff` has `text.ts` and `json.ts`. Rename or split the generated file and update the export in
  `packages/core/src/index.ts`.
- The generated `run` mode is replaced by real mode ids (`convert`, `validate`, `encode`, `decode`, ...). Mode ids
  appear in message keys (`tool_<slug>_mode_<id>`), so rename those in both catalogues too.
- A tool that grows an existing one (the TOML, XML and CSV formats in `format`, `nato` in `codec`) is not generated
  at all: add the format or codec to the existing schema, its tests and its messages, and add the old slugs as
  `aliases` of the right mode with preset `params`.
- Old it-tools slugs are tracked in `packages/tools/src/legacySlugs.ts`. When a tool takes over a slug (as the tool's
  slug or as an alias), remove it from `PENDING_LEGACY_SLUGS`; a test fails otherwise, and another pins the number
  of pending slugs, so update that count too.

## 2. The finishing steps the generator cannot do

1. **Make the core test real.** Replace the "replace me" test with the first behaviour you want (see "The TDD loop").
   `pnpm test` stays red until you do; that is deliberate, so an untested tool cannot be merged.
2. **Label the form, or add an end-to-end driver.** A form tool needs a label for every input and output field in
   both catalogues (see "5. The UI"); a test fails while one is missing. The e2e smoke test then drives it with the
   generic `tests/e2e/formDriver.ts`, which fills the form from the mode's `example`. A tool with a custom UI instead
   needs an entry in `tests/e2e/drivers.ts`; the smoke test fails without one. A driver fills the tool's UI from the
   mode's `example` and returns the element that must show output:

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
randomness arrive through the `Deps` argument of `run`, which tests replace with `createFixedDeps()` (from `@tooly/tools/testing`) for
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
| `ui` | Hints for the generic form UI: when it runs and which widget a string field gets. See "5. The UI". |

### Browser or server

Run in the browser unless you must not. A browser tool never sends input anywhere, which is the project's main
promise. Choose `runsOn: 'server'` only when the browser cannot do the job (it needs raw network access, such as DNS)
and tell the user in the UI: server tools show a badge and a note that the input is sent to the server.

Server tools exist only when the operator enables `SERVER_TOOLS`. Rules for them:

- The UI must not import the spec, the manifest or `@tooly/core` (the implementation would end up in the browser
  bundle). The form UI already works from `tool.serverModes`, the metadata the page build passes in. A custom UI does
  the same and calls the server through `runMode`: copy the structure of `apps/web/src/tools/dns-lookup/UI.svelte`;
  the generated UI for `--server --ui custom` already has it.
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

### A tool that only works in the browser

A few tools have nothing to compute that an HTTP call could return: the stopwatch reads the page's own clock, the
key code, camera and screen-info tools read the user's keyboard, camera and device, and the emoji picker, the benchmark
builder and the rich-text editor are pages with no server-side result. Build them like this
(`apps/web/src/tools/stopwatch/` is the model):

- One mode with `runsOn: 'browser'`, `api: false`, empty `input` and `output` schemas, `example: {}` and a `run` that
  returns `{}`. Say why in a comment next to the flag.
- A custom UI (`--ui custom`) that never calls `runMode` or the worker. Everything lives on the main thread; keep
  logic that needs no library in a plain module of the UI folder (`elapsed.ts`), because the main thread may not
  import values from `@tooly/core`. Take the clock, or any other browser source, as a prop with the real one as the
  default, so tests drive it by hand and never read the real one.
- Delete the generated core folder and its export in `packages/core/src/index.ts`: there is no core code.
- Keep the registrations the generator made in `lib/browserModes.ts` and `tools/specs.ts`. The worker never runs this
  mode, but a test requires a worker implementation for every browser tool, and `specs.ts` is what the form UI would
  load if a later tool of this kind used it.
- What an `api: false` mode gets everywhere, without further work: no route under `/api/v1` (404), no entry in the
  OpenAPI document (and none in its tag list when it is the tool's only mode), no "Use via API" panel, no row in the
  inline-budget test, and a CLI refusal: `tooly <tool> <mode>` prints
  `error [browser-only]: This mode only works in the web app.` and exits 2. The CLI marks the mode with
  `(web app only)` in `tooly list`, in `tooly <tool> --help`, in the message for a missing mode and in the help of the
  mode itself; `tooly list --json` keeps listing it with `"api": false`.
- Nothing is stored and nothing goes to the URL: declare no `urlFields` or `persistFields`.
- A library that has to run on the main thread (the editor's Tiptap and ProseMirror) belongs to the UI chunk of that one
  page: `uiOnlyLibraryProblems` in `apps/web/scripts/bundleChecks.ts` fails the build when another chunk or page loads
  it. Any other library runs in the worker and gets a `LIBRARIES` marker in `apps/web/scripts/check-build.ts`.
- A page that opens the camera is tested only with a browser that has fake media devices: start it with
  `--use-fake-device-for-media-stream` and `--use-fake-ui-for-media-stream` (`FAKE_CAMERA_ARGS` in
  `tests/e2e/support/env.ts`), never with the machine's own camera.
- The e2e driver in `tests/e2e/drivers.ts` operates the controls and returns the element that shows the result.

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

A tool without an entry in `TOOL_UIS` (`apps/web/src/tools/index.ts`) renders through the generic form UI,
`apps/web/src/components/FormTool.svelte`. It builds one control per input field from the mode's schema
(`apps/web/src/lib/formModel.ts`), runs the mode, shows the output, and handles the URL, remembered settings, secret
rules, errors, mode tabs and "Use via API" the same way the custom UIs do. Browser modes get their schemas from the
spec; server modes from metadata computed when the page is built, so the browser never loads a server tool's spec.
That form metadata is computed only for tools without a custom UI.

| Input field schema | Control |
| --- | --- |
| `v.string()` with `v.maxLength(n)`, n <= 200 | single-line text |
| `v.string()` with a larger or no `maxLength` | multi-line text with a character count |
| `v.number()` | number input; `v.minValue` and `v.maxValue` become its limits, `v.integer()` its step of 1 (else any fraction) |
| `v.boolean()` | checkbox |
| `v.picklist([...])` | select |
| `v.array(v.picklist([...]))` | a group of checkboxes |
| the `binary.input` field: `bytes()` with `v.maxLength(bytes)` (required) | file picker and drop zone |

Any other field (an object, a union, an array of free strings, ...) makes the form refuse the mode with an error that
names tool, mode and field: such a tool needs a custom UI. Optional fields start at their default.

The mode's `ui` hints adjust the form:

```ts
ui: {
  run: 'submit', // 'live' runs 150 ms after each change; 'submit' runs on a button.
  fields: { key: { widget: 'secret' } }, // or 'textarea' for a short string that may span lines
  imageField: 'svg', // a string output field that holds a complete SVG document
},
```

`run` defaults to `'submit'` for `secret` and server modes, else `'live'`. A `secret` widget is a password field with a
reveal button; its value never reaches the URL or storage, whatever the mode declares.

The output is shown by its shape: an object with the single string field `text` in an output pane with copy and
download; the `binary.output` bytes as a download (never opened in the page); anything else as a result view (scalar
fields as a definition list, string arrays as lists, arrays of flat objects as tables, the rest as indented JSON).

`imageField` names a string output field that holds a complete SVG document. The form then shows the image above the
result, through an `<img>` whose `src` is a `data:image/svg+xml;base64,` URL made from the UTF-8 bytes, with a
download button (`<slug>.svg`, type `image/svg+xml`); the SVG source is still shown as text with its copy button, like
every other field. Only SVG, and only through `<img>`: an image never runs the scripts in an SVG or loads anything it
refers to, so a document built from user input cannot act on the page. The form never uses `{@html}`, an inline
`<svg>`, `<object>` or `<iframe>`, and the CSP stays as it is (`img-src` already allows `data:`). Escape each value
where you write it into the document (`escapeMarkup` in core) and accept colours only as `#rrggbb`. A downloaded
`.svg` opened directly in a browser can run scripts, so a tool's SVG must never contain script or event attributes
built from input. The field must be a string in the output schema, and the mode's output must be a result view, not
the single-field `text` pane or a file download, which show no image (`manifests.test.ts` and the form model check
this).

Labels come from messages in both catalogues; hyphens in slugs, fields and values become underscores:

| Key | Text | Required |
| --- | --- | --- |
| `tool_<slug>_field_<field>` | label of an input field | yes: a test fails without it, per locale |
| `tool_<slug>_out_<field>` | label of an output field (and of a table column) | yes |
| `tool_<slug>_option_<field>_<value>` | label of a select or checkbox option | no: the raw value is shown |
| `tool_<slug>_value_<field>_<value>` | label of a string output field, or of a string in a list of one (a type or an error code, say) | no: the raw value is shown |

The page build passes exactly these messages to the browser, in the page's locale (`formMessages` in `lib/i18n.ts`).

A table cell shows its raw value (only a top-level string field and a list of strings get `_value_` labels). When a
result needs explaining, such as what a status means or what the tool does not check, give the tool an optional page
note, `tool_<slug>_page_note`, in both catalogues (not `tool_<slug>_note`, which custom UIs use for their own
messages). The page renders it below the tool at build time (`lib/toolNote.ts`), as
text: paragraphs separated by a blank line, and a block whose lines start with `- ` (after an optional title line) as
a list. `pdf-signature` uses it for its legend and its list of what is not checked.

**When to write a custom UI** (`--ui custom`): only when the form cannot express the tool. For example an input the
schema types as an object (a JSON payload edited as text), output that needs more than text and tables (a colour
swatch, a diff), interaction across modes (the codec's swap button), or a field that depends on another field's value.
Compose it from the shared components in `apps/web/src/components` (`ToolFrame`, `TextInput`, `OutputPane`,
`SelectField`, `ApiExample`, `ToolErrorBanner`, ...). They handle labels, the live region for screen readers, copy and
download, outdated-output markers and layout. All visible text comes from Paraglide messages
(`m.some_key({}, { locale })`) in both `en.json` and `de.json`; shared words such as "Input" and "Output" already exist
as `ui_*` keys. Tool UI code may not use the network (lint forbids `fetch` and friends; only the shared helper behind
`runMode` may talk to the server) and may not touch browser storage directly (use the session helpers). A custom UI
needs an e2e driver.

## 6. Dependencies

Prefer a well-maintained package to writing your own, and ask before adding one. A dependency must have an
MIT-compatible licence: MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, 0BSD, CC0-1.0, BlueOak-1.0.0 or Unlicense.
Pin it to an exact version. The package manager refuses versions that are less than a day old; never work around that
with `minimumReleaseAgeExclude`. Browser tool code must not pull in anything that makes network requests.

### Limits shared by the data tools

Anything that parses or writes structured text uses the limits in `packages/core/src/format/limits.ts`, so the tools
refuse the same things in the same way: `MAX_DEPTH` (256 levels), `MAX_ERRORS` and `MAX_MESSAGE_LENGTH` for
diagnostics, and `MAX_WRITTEN_LENGTH` (16 Mi characters, chosen so that any result the API would return is allowed).
Writers estimate their output (`estimate.ts`) and call `assertWithinLimit` before building any text, because indentation
can turn a small deeply nested document into gigabytes. Use `diagnostic()` and `toError()` for syntax errors: they
clip the message and never quote the input. A tool whose cost is not linear in its input (a quadratic diff, an
exponential-looking formatter) needs a bound of its own that is counted in input units, not time, so the same input
gives the same answer everywhere; the 5 second limit of the browser worker is the last resort, not a design.

Write each limit a user can hit into the README's "Known limits" list, and into the mode's description message only
where that description already states limits.

### The build checks

`pnpm build` runs `apps/web/scripts/check-build.ts` on the output. Two of its checks matter when you add a library:

- `LIBRARIES` maps each library that must run in the worker to a text marker only that library contains (an error
  message). The build fails if the marker is missing from the worker's chunks (the library was not bundled where
  expected) or present in a chunk the main thread loads (the library leaked into the page). Add your library here
  with a marker you have grepped for in the built chunk.
- `FORBIDDEN` and `NEVER_SHIPPED` list code that must be in no chunk at all (the DNS libraries, and the command-line
  parser of `sql-formatter`). Add an entry when a dependency drags in something your licence review excluded.

### Licence gates

`pnpm licenses:check` reads the licence of every production dependency of every workspace package and fails on one
outside the allowed list. Two mechanisms exist for the rare package the list cannot express. Both are decisions of
the project owner: never add to either to make a check pass; stop and ask.

- `scripts/license-exceptions.json` lets a named package through with a licence that is not on the list (LGPL or MPL
  build-time tools, or a package whose use is limited to the build). Each entry has a name, the exact licence and a
  reason. It matches one name and one licence, and the file is validated.
- `scripts/lib/licenses/licenseFallbacks.ts` supplies the standard MIT text for a package that declares MIT but
  ships no licence file, so the third-party licence notice can still be generated. Each entry names an exact version
  and the copyright line from the package's own author field.

- `scripts/lib/licenses/licenseElections.ts` lets the notices of the server and web builds accept one package whose declared
  licence is not an SPDX expression the policy reads (`MIT or MPL-2.0`), taken under one allowed licence. An entry
  names the package, one exact version, the exact declared string, the licence and the file of the package that holds
  its text; the SPDX parser stays strict for everything else.

`pnpm pins:check` requires exact versions in every `package.json`; see [ci.md](ci.md).

## 7. Before you open the pull request

- `pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build && pnpm pins:check &&
  pnpm licenses:check` all pass, and `pnpm openapi:write` leaves no diff.
- No "replace me" text, no `[TODO de]` text and no "TODO: describe" text is left.
- Every input and output field has its labels (form UI), or the e2e driver exists (custom UI). If a browser is
  available, run `pnpm e2e` (set `E2E_BROWSER_EXECUTABLE` to a Chromium-based browser if Playwright's own cannot be
  downloaded).
- Limits a user can hit are in the README's "Known limits".
- You tick the box in the pull request template: "I did not copy code, tests or text from it-tools".
