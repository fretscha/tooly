# tooly Milestone 2A Implementation Plan: foundations, Data formats, Encode

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the codebase ready for about 45 more tools (no double-shipped code, a generic form UI, a legacy-slug ledger, the Milestone 1 carry-overs fixed), then reach parity for the Data formats and Encode categories.

**Architecture:** Each tool folder splits into `schema.ts` (schemas and metadata, safe for the browser's main thread) and `tool.ts` (adds `run`, loaded only by the Web Worker, the server and the CLI). Tools without special interaction render through one schema-driven `FormTool` component. Format Studio gains TOML, XML and CSV output behind the existing `convertFormat` / `validateFormat` functions.

**Tech Stack:** unchanged from Milestone 1, plus `smol-toml`, `fast-xml-parser`, `papaparse`, `sql-formatter`, `diff`.

**Spec:** `docs/superpowers/specs/2026-11-11-tooly-rewrite-design.md`. Roadmap: `docs/superpowers/plans/2026-11-13-tooly-milestone-2-roadmap.md`.

## Global Constraints

- **Clean-room, MIT.** Never open, copy or paraphrase it-tools source, tests or translations. Only its URL slugs may be reused.
- **Parity only.** No feature from the spec's "Additions from issues" column unless a task names it.
- **Dependencies:** licences MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, 0BSD, CC0-1.0, BlueOak-1.0.0 or Unlicense. Exact pins of the newest version pnpm's 1-day release-age gate accepts. Never add `minimumReleaseAgeExclude`. Deny dependency build scripts unless required. Check each library's current docs with context7 before using its API. `pnpm pins:check` and `pnpm licenses:check` must pass.
- **No runtime network from browser-side code;** CSP unchanged (`default-src 'self'`, no `unsafe-inline`, no `unsafe-eval`). Never weaken the CSP, auth or netguard to make something work.
- **Core code is pure:** no DOM, no `Date.now()`, no `Math.random()`, no `crypto.getRandomValues()`; time and randomness only through `Deps`.
- **TDD:** failing test first, watch it fail, then implement. A fast-check round-trip property for every encode/decode or convert pair.
- **Errors:** `ToolError` with a stable kebab-case `code` for bad user input; never a bare `Error`. Validation and error messages never echo received values.
- **Bounds:** every string and number in an input schema is bounded. Text inputs keep the 1,000,000-character cap unless a task says otherwise. Every writer checks its output size before writing (`assertWritable`, limit `MAX_WRITTEN_LENGTH` = 16,777,216).
- **i18n:** every new message exists in `en.json` and `de.json` with a real German translation; no `[TODO de]` left.
- **Per task, before commit:** `pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build`; `pnpm openapi:write` when a manifest changed; an e2e driver or the generic one covers each new tool.
- **Formatting:** Prettier, 120 characters. Comments explain why.
- **Commits:** conventional-commit style, at least one per task, on branch `milestone-2a`. No AI attribution lines (the commit hook rejects them). Never commit `.superpowers/`, `dist/` or Playwright output. Never push.

## Calls made while planning (please check)

| Call | Why | Cost if wrong |
|---|---|---|
| Five new dependencies: `smol-toml`, `fast-xml-parser`, `papaparse`, `sql-formatter`, `diff` | Parsing and diffing are solved problems | Swap one library behind `convertFormat` or the diff function |
| JSON structural diff is hand-written (about 60 lines) | Libraries compare JavaScript numbers, which loses big integers | Replace with a package later |
| XML text values stay strings (`<n>007</n>` gives `"007"`) | Guessing numbers loses leading zeros | Add a "parse numbers" option |
| XML mapping uses `@_name` for attributes and `#text` for text | It is fast-xml-parser's default and documented | Old outputs differ from the old site's mapping |
| Any XML input containing `<!ENTITY` is rejected | Entity expansion is the classic XML attack | Rare documents with harmless entities are refused |
| NATO encodes spaces as `(space)` and keeps unknown characters | Makes decoding unambiguous | Cosmetic difference from the old tool |
| CSV is output-only, CRLF line ends, nested values as JSON text | Parity is "JSON to CSV" | Add CSV input in Milestone 3 |
| Static files are compressed on first request and cached in memory | The image is read-only and startup must stay fast | About 2 MB more memory |
| The API's validation errors gain an optional `rule` field | Lets the web UI translate server-side validation | One additive API field |

## Review Focus

Inputs the spec implies and that no Milestone 1 test covers. Each has a test in the task named.

1. **Hostile XML:** entity bombs and external entities. Expected: `invalid-xml`, no expansion, no file or network access. → Task 8.
2. **Output blow-up in the new writers:** a 1 MB input that nests deeply (XML indentation, repeated TOML table headers). Expected: `output-too-large` before anything is written, as for JSON and YAML. → Tasks 7 and 8.
3. **Two large unrelated texts in the diff tool.** Expected: `diff-too-large` quickly, not a five-second timeout. → Task 11.
4. **Spreadsheet formulas in CSV cells** (`=cmd|…`). Expected: data unchanged by default; an opt-in flag neutralises them; numbers are never altered. → Task 9.
5. **Old URLs in German and with the real old spelling.** `/de/json-prettify` must land on Format Studio in German. → Tasks 1 and 13.

## File Structure

```
packages/tools/src/
  contract.ts                 + ModeSpec, ToolSpec, defineModeSpec, defineToolSpec, withRun, implementTool, ModeUi
  legacySlugs.ts              LEGACY_SLUGS, PENDING_LEGACY_SLUGS
  tools/<slug>/schema.ts      spec: schemas + metadata, no @tooly/core runtime import
  tools/<slug>/tool.ts        implementTool(spec, [withRun(...)])
  tools/sql-format/, tools/diff/
packages/core/src/
  format/{toml.ts,xml.ts,csv.ts}   new readers and writers
  sql/sql.ts   diff/{text.ts,json.ts}   codec/nato.ts
apps/web/src/
  lib/formModel.ts            schema → plain FormModel
  components/FormTool.svelte, ResultView.svelte
  tools/specs.ts              slug → lazy spec import
  tools/diff/UI.svelte        custom UI
apps/server/src/static/compress.ts
tests/e2e/formDriver.ts
```

---

### Task 1: Legacy slug ledger

**Files:**
- Create: `packages/tools/src/legacySlugs.ts`, `packages/tools/src/legacySlugs.test.ts`
- Modify: `packages/tools/src/index.ts`, `packages/tools/src/tools/format/tool.ts` (two aliases)

**Interfaces:**
- Produces: `LEGACY_SLUGS: readonly string[]`, `PENDING_LEGACY_SLUGS: readonly string[]`, both exported from `@tooly/tools`.

- [ ] **Step 1: Write the failing test**

```ts
import { LEGACY_SLUGS, PENDING_LEGACY_SLUGS, registry } from './index.ts';

const resolves = (slug: string) => registry.resolveAlias(slug) !== undefined || registry.getTool(slug) !== undefined;

test('the ledger has 86 unique kebab-case slugs', () => {
  expect(new Set(LEGACY_SLUGS).size).toBe(86);
  for (const slug of LEGACY_SLUGS) expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
});
test('every pending slug is a legacy slug', () => {
  for (const slug of PENDING_LEGACY_SLUGS) expect(LEGACY_SLUGS).toContain(slug);
});
test.each(LEGACY_SLUGS)('%s resolves, or is pending and does not resolve', (slug) => {
  expect(resolves(slug)).toBe(!PENDING_LEGACY_SLUGS.includes(slug));
});
```

- [ ] **Step 2: Run it; expect FAIL** (module missing).
- [ ] **Step 3: Create `legacySlugs.ts`** with exactly these 86 slugs, in this order, under a comment saying the list is the public site's URL paths and was recorded from memory:

```
token-generator hash-text bcrypt uuid-generator ulid-generator encryption bip39-generator hmac-generator
rsa-key-pair-generator password-strength-analyser pdf-signature-checker date-converter base-converter
roman-numeral-converter base64-string-converter base64-file-converter color-converter case-converter
text-to-nato-alphabet text-to-binary text-to-unicode yaml-to-json-converter yaml-to-toml json-to-yaml-converter
json-to-toml list-converter toml-to-json toml-to-yaml xml-to-json json-to-xml markdown-to-html url-encoder
html-entities url-parser device-information basic-auth-generator og-meta-generator otp-generator mime-types
jwt-parser keycode-info slugify-string html-wysiwyg-editor user-agent-parser http-status-codes json-diff
safelink-decoder qrcode-generator wifi-qrcode-generator svg-placeholder-generator camera-recorder git-memo
random-port-generator crontab-generator json-prettify json-minify json-to-csv sql-prettify chmod-calculator
docker-run-to-docker-compose-converter xml-formatter yaml-prettify email-normalizer regex-tester regex-memo
ipv4-subnet-calculator ipv4-address-converter ipv4-range-expander mac-address-lookup mac-address-generator
ipv6-ula-generator math-evaluator eta-calculator percentage-calculator chronometer temperature-converter
benchmark-builder lorem-ipsum-generator text-statistics emoji-picker string-obfuscator text-diff
numeronym-generator ascii-text-drawer phone-parser-and-formatter iban-validator-and-parser
```

`PENDING_LEGACY_SLUGS` is every slug of that list that does not resolve after this task. Add the aliases `json-prettify` (`convert`, `from=json`, `to=json`) and `yaml-prettify` (`convert`, `from=yaml`, `to=yaml`) to the format manifest; keep `json-viewer` and `yaml-viewer`.

- [ ] **Step 4: Run the test; expect PASS.** `pnpm openapi:write` (no change expected).
- [ ] **Step 5: Commit** `feat(tools): legacy slug ledger with a pending list`.

---

### Task 2: Split specs from implementations

Today each tool UI imports the full manifest, so its libraries land in the UI chunk and again in the worker chunk.

**Files:**
- Modify: `packages/tools/src/contract.ts`, `packages/tools/package.json` (export `"./specs/*": "./src/tools/*/schema.ts"`), all six `packages/tools/src/tools/*/tool.ts`
- Create: `packages/tools/src/tools/<slug>/schema.ts` for the six tools; `apps/web/src/tools/specs.ts`
- Modify: `apps/web/src/lib/{runMode.ts,toolSession.svelte.ts,validateInput.ts,apiExample.ts}`, the five browser tool UIs, `apps/web/scripts/check-build.ts`, `eslint.config.js`, `scripts/lib/toolTemplates.ts`, `scripts/lib/generateTool.ts`
- Test: `packages/tools/src/contract.test.ts`, `apps/web/src/tools/specs.test.ts`, generator tests

**Interfaces:**
- Produces (in `contract.ts`):

```ts
export type ModeSpec<I = unknown, O = unknown> = Omit<ModeDef<I, O>, 'run'>;
export interface ToolSpec extends Omit<ToolDef, 'modes'> { modes: ModeSpec[] }
export function defineModeSpec<I, O>(spec: ModeSpec<I, O>): ModeSpec<I, O>;
export function defineToolSpec(spec: ToolSpec): ToolSpec;
export function withRun<I, O>(spec: ModeSpec<I, O>, run: ModeDef<I, O>['run']): ModeDef<I, O>;
/** Throws when `modes` does not carry exactly the spec's mode ids in the spec's order. */
export function implementTool(spec: ToolSpec, modes: ModeDef[]): ToolDef;
```

- `schema.ts` exports `<ident>Spec` and one named `ModeSpec` per mode; `tool.ts` keeps exporting `<ident>Tool`.
- `apps/web/src/tools/specs.ts`: `SPECS: Record<string, () => Promise<ToolSpec>>` for every tool with a browser mode.
- `runMode(tool: ToolSpec, mode: ModeSpec, rawInput)` and `createToolSession(tool: ToolSpec, …)` take specs.

- [ ] **Step 1: Write failing tests**

```ts
// contract.test.ts
const a = defineModeSpec({ id: 'a', title: 'A', input: v.object({}), output: v.object({}), example: {}, runsOn: 'browser' });
const b = defineModeSpec({ ...a, id: 'b' });
const spec = defineToolSpec({ slug: 't', name: 'T', description: '', category: 'text', keywords: [], aliases: [], modes: [a, b] });
test('implementTool keeps metadata and attaches run', () => {
  const tool = implementTool(spec, [withRun(a, () => ({})), withRun(b, () => ({}))]);
  expect(tool.modes.map((m) => m.id)).toEqual(['a', 'b']);
  expect(typeof tool.modes[0]?.run).toBe('function');
});
test('a missing, extra or reordered mode is rejected', () => {
  expect(() => implementTool(spec, [withRun(a, () => ({}))])).toThrow(/t: modes/);
  expect(() => implementTool(spec, [withRun(b, () => ({})), withRun(a, () => ({}))])).toThrow(/t: modes/);
});
```

```ts
// specs.test.ts: SPECS has exactly the registry's tools that have a browser mode, and each loaded spec's slug matches its key.
```

- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement the contract functions; split the six tools.** A `schema.ts` may import types from `@tooly/core` but no runtime value; constants a schema needs (for example the JWT algorithm list) move into the schema file and core imports nothing from tools. The dns-lookup UI keeps using build-time metadata only.
- [ ] **Step 4: Switch the web app to specs.** UIs import `@tooly/tools/specs/<slug>`; only `lib/browserModes.ts` (worker side) imports `@tooly/tools/tools/*`.
- [ ] **Step 5: Add the guards.**
  - ESLint: under `apps/web/src/**` except `lib/browserModes.ts`, `lib/modeWorker.ts` and build-time files (`lib/toolMeta.ts`, `lib/catalog.ts`, pages), forbid importing `@tooly/core` values and `@tooly/tools/tools/*`. A lint fixture test proves the rule fires.
  - `check-build.ts`: turn the report "library X is in: …" into an assertion that `jose`, `yaml` and `lossless-json` markers appear only in chunks reachable from the worker entry, and report each tool UI chunk's gzip size.
- [ ] **Step 6: Update the generator** to write `schema.ts` + `tool.ts` and to add the spec loader line to `specs.ts`; its tests cover both files and the rollback.
- [ ] **Step 7: Run all checks and `pnpm e2e`.** Record the Format UI chunk size before and after in the report (before: about 37.8 KiB gzip).
- [ ] **Step 8: Commit** `refactor(tools): split specs from implementations so libraries ship once`.

---

### Task 3: Strict number coercion

**Files:** Modify `packages/tools/src/contract.ts`; Test `packages/tools/src/contract.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
const mode = defineModeSpec({ id: 'm', title: 'M', input: v.object({ n: v.number() }), output: v.object({}), example: { n: 1 }, runsOn: 'browser' });
test.each([['12', 12], ['-3.5', -3.5], ['0', 0], ['0.25', 0.25]])('%s becomes a number', (raw, expected) => {
  expect(coerceInput(mode, { n: raw })).toEqual({ n: expected });
});
test.each(['1e3', '0x2', '0b1', '007', ' 5', '5 ', '+5', '.5', '5.', 'Infinity', 'NaN', '', '-0'])('%j stays a string', (raw) => {
  expect(coerceInput(mode, { n: raw })).toEqual({ n: raw });
});
```

- [ ] **Step 2: Run; expect FAIL** for `1e3`, `0x2`, `0b1`, `007`, ` 5`, `5 `, `+5`, `.5`, `5.`, `Infinity`, `-0`.
- [ ] **Step 3: Implement:** convert only strings matching `/^-?(0|[1-9]\d*)(\.\d+)?$/`, except `-0`. `coerceInput` accepts a `ModeSpec`.
- [ ] **Step 4: Run all tests** (CLI and URL-state tests must still pass). `docs/api.md`: one sentence on the accepted number form.
- [ ] **Step 5: Commit** `fix(tools): accept only plain decimal numbers from URL, alias and CLI strings`.

---

### Task 4: Localised validation messages

**Files:**
- Modify: `packages/tools/src/issues.ts`, `apps/server/src/api/execute.ts` (and `problem.ts` if the error entry type lives there), `apps/server/src/api/openapi.ts`, `apps/web/src/lib/{validateInput.ts,runResult.ts,serverCall.ts,errorText.ts}`, `apps/web/messages/{en,de}.json`, `docs/api.md`
- Test: `packages/tools/src/issues.test.ts`, `apps/web/src/lib/errorText.test.ts`, server API test, `tests/e2e/specs/i18n.spec.ts`

**Interfaces:**
- Produces:

```ts
export type IssueRule = 'required' | 'type' | 'one-of' | 'length' | 'value' | 'format' | 'custom';
export interface IssueSummary { rule: IssueRule; expected?: string; message: string }
export function summarizeIssue(issue: v.BaseIssue<unknown>, allowed?: readonly string[]): IssueSummary;
```

`describeIssue` returns `summarizeIssue(...).message` and its English output does not change. `RunFailure` gains optional `rule` and `expected`. Each entry of a problem's `errors[]` gains optional `rule` and `expected`.

- [ ] **Step 1: Write failing tests**

```ts
const schema = v.object({ n: v.pipe(v.number(), v.maxValue(8)), c: v.picklist(['a', 'b']), t: v.pipe(v.string(), v.maxLength(3)) });
const first = (input: unknown) => summarizeIssue(v.safeParse(schema, input).issues![0]!);
test('rules', () => {
  expect(first({ c: 'a', t: '' })).toMatchObject({ rule: 'required' });
  expect(first({ n: 'x', c: 'a', t: '' })).toMatchObject({ rule: 'type', expected: 'a number' });
  expect(first({ n: 9, c: 'a', t: '' })).toMatchObject({ rule: 'value', expected: '<=8' });
  expect(first({ n: 1, c: 'z', t: '' })).toMatchObject({ rule: 'one-of' });
  expect(first({ n: 1, c: 'a', t: 'toolong' })).toMatchObject({ rule: 'length', expected: '<=3' });
});
test('no summary contains the received value', () => {
  expect(JSON.stringify(first({ n: 1, c: 'a', t: 'SECRET-VALUE' }))).not.toContain('SECRET-VALUE');
});
```

```ts
// errorText.test.ts
expect(fieldErrorText({ ok: false, code: 'invalid-input', message: 'expected value <=8', field: 'n', rule: 'value', expected: '<=8' }, 'n', 'de'))
  .toBe('Erwarteter Wert: <=8');
// a failure without `rule` falls back to its message
```

- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.** Messages `error_rule_required`, `error_rule_type`, `error_rule_one_of`, `error_rule_length`, `error_rule_value`, `error_rule_format` in both catalogues (`{expected}` parameter); `custom` shows the schema author's message. The server copies `rule`/`expected` into `errors[]`; `serverCall` copies them into the failure.
- [ ] **Step 4: e2e:** on `/de/id`, a count of `5000` shows a German field error. `pnpm openapi:write`; the diff adds only the two optional properties.
- [ ] **Step 5: Commit** `feat: translate validation errors in the web UI`.

---

### Task 5: Compress static responses

**Files:** Create `apps/server/src/static/compress.ts`, `apps/server/src/test/compress.test.ts`; Modify `apps/server/src/static/serve.ts`, `apps/server/src/api/docs.ts`, `docs/configuration.md` (memory note)

**Interfaces:**
- Produces: `createCompressor(): { encode(key: string, body: Uint8Array, contentType: string, acceptEncoding: string | undefined): Promise<{ body: Uint8Array; encoding?: 'br' | 'gzip' }> }`

- [ ] **Step 1: Write failing tests** against the app with a fixture static directory:
  - `Accept-Encoding: br, gzip` on a 4 kB `.js` file → `Content-Encoding: br`, `Vary: Accept-Encoding`, body decompresses to the original bytes, `Content-Length` matches the compressed body.
  - `Accept-Encoding: gzip` → gzip; no header → identity, still `Vary: Accept-Encoding`.
  - `Accept-Encoding: br;q=0, gzip` → gzip; `identity` only → identity.
  - A 500-byte `.js` file and a `.png` are never compressed.
  - 20 concurrent first requests compress once (spy on the zlib call) and all get identical bytes.
  - `HEAD` returns the same headers without a body.
  - `/api/docs`' Scalar bundle is served compressed, and its ETag differs between encodings.
  - API responses (`/api/v1/*`, `/internal/*`) are never compressed (they can carry secrets next to attacker-chosen input).
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement** with `node:zlib` async brotli (quality 9) and gzip (level 9), compressible types `text/*`, JavaScript, JSON, SVG, XML, web manifest, minimum 1024 bytes; cache one promise per `key + encoding`; compress the content after the base-path placeholder was replaced. A compression failure is logged and the identity body served.
- [ ] **Step 4: Run all checks;** `pnpm e2e` (the request monitor must stay clean).
- [ ] **Step 5: Commit** `feat(server): brotli and gzip for static files`.

---

### Task 6: Generic form UI

**Files:**
- Modify: `packages/tools/src/contract.ts` (`ModeUi`), `apps/web/src/tools/types.ts`, `apps/web/src/lib/toolMeta.ts`, `apps/web/src/components/ToolLoader.svelte`, `apps/web/src/lib/i18n.ts`, `tests/e2e/drivers.ts`, `tests/e2e/specs/smoke.spec.ts`, generator templates, `docs/adding-a-tool.md`
- Create: `apps/web/src/lib/formModel.ts`, `apps/web/src/components/{FormTool.svelte,ResultView.svelte}`, `tests/e2e/formDriver.ts`, tests beside each

**Interfaces:**
- Produces (contract):

```ts
export interface ModeUi {
  /** 'live' runs 150 ms after a change; 'submit' runs on a button. Default: 'submit' for secret and server modes, else 'live'. */
  run?: 'live' | 'submit';
  fields?: Record<string, { widget?: 'textarea' | 'secret' }>;
}
// ModeSpec gains: ui?: ModeUi
```

- Produces (web):

```ts
export type FieldKind = 'text' | 'textarea' | 'secret' | 'number' | 'boolean' | 'select' | 'multi-select' | 'file';
export interface FormField { name: string; kind: FieldKind; required: boolean; default?: unknown; options?: string[]; min?: number; max?: number; maxLength?: number }
export interface FormModel { modeId: string; run: 'live' | 'submit'; fields: FormField[]; output: 'text' | 'file' | 'result' }
/** Throws an Error naming tool/mode/field for a schema the form cannot render. */
export function formModel(toolSlug: string, mode: ModeSpec): FormModel;
```

`ServerModeInfo` gains `form: FormModel`. `ToolLoader` mounts `TOOL_UIS[slug]` when present, otherwise `FormTool`.

- [ ] **Step 1: Write failing tests for `formModel`**

```ts
const mode = defineModeSpec({
  id: 'run', title: 'Run', runsOn: 'browser', example: { text: 'a' },
  input: v.object({
    text: v.pipe(v.string(), v.maxLength(1_000_000)),
    name: v.optional(v.pipe(v.string(), v.maxLength(80)), ''),
    kind: v.optional(v.picklist(['a', 'b']), 'a'),
    kinds: v.optional(v.array(v.picklist(['a', 'b'])), []),
    count: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(9)), 2),
    strict: v.optional(v.boolean(), false),
    key: v.pipe(v.string(), v.maxLength(100)),
  }),
  output: v.object({ text: v.string() }),
  ui: { fields: { key: { widget: 'secret' } } },
});
test('field kinds follow the schema', () => {
  const model = formModel('demo', mode);
  expect(model.fields.map((f) => [f.name, f.kind])).toEqual([
    ['text', 'textarea'], ['name', 'text'], ['kind', 'select'], ['kinds', 'multi-select'],
    ['count', 'number'], ['strict', 'boolean'], ['key', 'secret'],
  ]);
  expect(model.fields[4]).toMatchObject({ min: 1, max: 9, default: 2, required: false });
  expect(model).toMatchObject({ run: 'live', output: 'text' });
});
test('strings longer than 200 characters are textareas; an object field is rejected', () => {
  expect(() => formModel('demo', { ...mode, input: v.object({ o: v.object({}) }) })).toThrow(/demo\/run: field "o"/);
});
test('secret modes submit; binary fields are files', () => { /* secret: true → run 'submit'; binary.input → kind 'file'; binary.output → output 'file' */ });
```

- [ ] **Step 2: Run; expect FAIL. Implement `formModel`.** Output is `'text'` when the output schema is an object with the single string field `text`, `'file'` with `binary.output`, else `'result'`.
- [ ] **Step 3: Component tests first, then `FormTool.svelte` and `ResultView.svelte`.** Required behaviour, each with a test:
  - one labelled control per field, using the shared components (`TextInput`, `SecretInput`, `NumberField`, `SelectField`, `CheckboxField`, `FileDrop`); mode tabs when the tool has several modes;
  - labels from messages `tool_<slug>_field_<field>`, output labels `tool_<slug>_out_<field>`, option labels `tool_<slug>_option_<field>_<value>` when present, else the raw value; a missing field or output message is a test failure (a catalogue test checks every form tool in both locales);
  - `live` runs through `createToolRun` after 150 ms; `submit` shows a button; field errors appear next to the field (Task 4 wording), other errors in `ToolErrorBanner`;
  - URL and storage state through `createToolSession`, so `urlFields`/`persistFields` and the secret rules work unchanged; a test types into a `secret` field and asserts the URL, `localStorage` and every DOM attribute are free of the value;
  - `ResultView`: scalars as a definition list, arrays of strings as a list, arrays of flat objects as a table with a header row, everything else as indented JSON in `OutputPane`; all values rendered as text, never as HTML;
  - `ApiExample` under the same conditions as the custom UIs;
  - server modes use `tool.serverModes[].form` and never import a spec.
- [ ] **Step 4: Generic e2e driver.** `formDriver(model, messages)` fills controls by English label from the mode's example and returns the output region. The smoke spec uses a custom driver when `drivers[slug]` exists, else `formDriver`; it fails for a tool that has a custom UI but no driver.
- [ ] **Step 5: Generator.** `pnpm new-tool <slug> --category <c> [--server] [--ui custom]`: without `--ui custom` no `UI.svelte` is written, and the message keys for the placeholder mode's fields are added. Update `docs/adding-a-tool.md` (spec/tool split, form UI, when to write a custom UI).
- [ ] **Step 6: Run all checks and `pnpm e2e`.**
- [ ] **Step 7: Commit** `feat(web): schema-driven form UI for simple tools`.

---

### Task 7: Format Studio: TOML

**Files:** Create `packages/core/src/format/toml.ts` (+ test); Modify `packages/core/src/format/{format.ts,limits.ts,estimate.ts}`, `packages/tools/src/tools/format/{schema.ts,tool.ts}`, `apps/web/src/tools/format/formats.ts`, messages, `tests/e2e/specs/aliases.spec.ts` if a new parameter appears, `legacySlugs.ts`

**Interfaces:**
- Consumes: `convertFormat`, `validateFormat`, `assertWritable`, `toError`, `Diagnostic`.
- Produces: `FormatId` gains `'toml'`; `readToml(text): { value: unknown } | { error: Diagnostic }`, `stringifyToml(value): string`; error code `invalid-toml`; `Writer` gains `'toml'`.

- [ ] **Step 1: Write failing tests**

```ts
const conv = (from: FormatId, to: FormatId, text: string, indent = 0) => convertFormat({ from, to, text, indent });
test('integers keep every digit', () => {
  expect(conv('toml', 'json', 'big = 9223372036854775807\n')).toBe('{"big":9223372036854775807}');
  expect(conv('toml', 'json', conv('json', 'toml', '{"big":9223372036854775807}'))).toBe('{"big":9223372036854775807}');
});
test('dates become strings', () => {
  const out = JSON.parse(conv('toml', 'json', 'at = 1979-05-27T07:32:00Z\nday = 1979-05-27\n')) as { at: string; day: string };
  expect(new Date(out.at).toISOString()).toBe('1979-05-27T07:32:00.000Z');
  expect(out.day).toBe('1979-05-27');
});
test('tables and arrays of tables round-trip', () => {
  const json = '{"name":"tooly","db":{"port":5432},"users":[{"id":1},{"id":2}]}';
  expect(JSON.parse(conv('toml', 'json', conv('json', 'toml', json)))).toEqual(JSON.parse(json));
  expect(JSON.parse(conv('toml', 'json', conv('yaml', 'toml', conv('json', 'yaml', json, 2))))).toEqual(JSON.parse(json));
});
test.each([['null', '{"a":null}'], ['a root list', '[1,2]'], ['a mixed-type root', '"x"']])('%s cannot be written as TOML', (_n, json) => {
  expect(() => conv('json', 'toml', json)).toThrow(expect.objectContaining({ code: 'unrepresentable-value' }));
});
test('invalid TOML reports line and column', () => {
  expect(validateFormat('toml', 'a = 1\nb = \n')).toMatchObject({ valid: false, errors: [{ line: 2 }] });
  expect(() => conv('toml', 'json', 'a = = 1')).toThrow(expect.objectContaining({ code: 'invalid-toml' }));
});
test('repeated deep table headers are refused before writing', () => {
  const deep = (leaf: string) => '{"k":'.repeat(200) + leaf + '}'.repeat(200);
  const json = deep('[' + Array.from({ length: 60_000 }, () => '{}').join(',') + ']');
  expect(() => conv('json', 'toml', json)).toThrow(expect.objectContaining({ code: 'output-too-large' }));
});
```

(Use the code `assertWritable` already throws if it is not `output-too-large`.) Add a fast-check property: for JSON objects built from strings, safe integers, booleans, nested objects and same-shape arrays, `toml → json` of `json → toml` is deep-equal.

- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement** with `smol-toml`: integers read as `bigint` and mapped to the same lossless number type the JSON reader produces; `estimateWrittenLength` gets a TOML upper bound that counts the dotted header per table. Depth limit `MAX_DEPTH` applies.
- [ ] **Step 4: Manifest and UI.** `convert.from`/`convert.to` and `validate.format` picklists gain `toml`; description and keywords mention TOML; `indent` is ignored for TOML output (say so in the description). Aliases: `json-to-toml`, `toml-to-json`, `toml-to-yaml`, `yaml-to-toml`. Remove them from `PENDING_LEGACY_SLUGS`. Format labels in both locales.
- [ ] **Step 5: Run all checks,** `pnpm openapi:write`, `pnpm e2e` (alias spec covers the four new slugs).
- [ ] **Step 6: Commit** `feat(format): TOML in Format Studio`.

---

### Task 8: Format Studio: XML

**Files:** Create `packages/core/src/format/xml.ts` (+ test); Modify the same files as Task 7

**Interfaces:**
- Produces: `FormatId` gains `'xml'`; `readXml`, `stringifyXml(value, indent)`, `formatXml(text, indent): string`; error code `invalid-xml`; `Writer` gains `'xml'`.

- [ ] **Step 1: Write failing tests**

```ts
test('XML to JSON keeps text as strings and attributes under @_', () => {
  expect(JSON.parse(conv('xml', 'json', '<note id="1"><to>Ada</to><n>007</n></note>')))
    .toEqual({ note: { '@_id': '1', to: 'Ada', n: '007' } });
});
test('repeated elements become a list; mixed text uses #text', () => {
  expect(JSON.parse(conv('xml', 'json', '<r><i>a</i><i>b</i><p x="1">t</p></r>')))
    .toEqual({ r: { i: ['a', 'b'], p: { '@_x': '1', '#text': 't' } } });
});
test('JSON to XML and back', () => {
  const json = '{"note":{"@_id":"1","to":"Ada","tags":{"tag":["a","b"]}}}';
  expect(JSON.parse(conv('xml', 'json', conv('json', 'xml', json, 2)))).toEqual(JSON.parse(json));
});
test('markup characters are escaped', () => {
  expect(conv('json', 'xml', '{"a":"<b> & \\"c\\""}')).toContain('&lt;b&gt; &amp;');
});
test('formatting XML keeps comments, CDATA, the declaration and element order', () => {
  const out = conv('xml', 'xml', '<?xml version="1.0"?><a><b>1</b><!-- c --><![CDATA[x<y]]><d/></a>', 2);
  expect(out).toContain('<?xml version="1.0"?>');
  expect(out).toContain('\n  <b>1</b>');
  expect(out).toContain('<!-- c -->');
  expect(out).toContain('<![CDATA[x<y]]>');
  expect(out.indexOf('<b>')).toBeLessThan(out.indexOf('<d'));
});
test('indent 0 minifies', () => {
  expect(conv('xml', 'xml', '<a>\n  <b>1</b>\n</a>', 0)).toBe('<a><b>1</b></a>');
});
test.each([
  ['entity bomb', '<!DOCTYPE l [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;">]><l>&b;</l>'],
  ['external entity', '<!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]><r>&x;</r>'],
  ['unclosed tag', '<a><b></a>'],
  ['two roots', '<a/><b/>'],
  ['empty', ''],
])('%s is invalid XML', (_n, xml) => {
  expect(() => conv('xml', 'json', xml)).toThrow(expect.objectContaining({ code: 'invalid-xml' }));
  expect(validateFormat('xml', xml).valid).toBe(false);
});
test.each([['a list root', '[1]'], ['two root keys', '{"a":1,"b":2}'], ['an invalid element name', '{"1a b":1}']])('%s cannot be written as XML', (_n, json) => {
  expect(() => conv('json', 'xml', json)).toThrow(expect.objectContaining({ code: 'unrepresentable-value' }));
});
test('deep indentation is refused before writing', () => {
  const xml = '<a>'.repeat(200) + '<b/>'.repeat(60_000) + '</a>'.repeat(200);
  expect(() => conv('xml', 'xml', xml, 8)).toThrow(expect.objectContaining({ code: 'output-too-large' }));
});
```

Property: for generated element trees (names `[a-z]{1,5}`, text without leading/trailing whitespace), `xml → json → xml → json` is stable.

- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement** with `fast-xml-parser`: reject any input containing `<!ENTITY` before parsing and keep the library's entity processing for DOCTYPE entities off; validate with its validator first so errors carry line and column; `xml → xml` uses the order-preserving mode; no number or boolean parsing of text; nesting above `MAX_DEPTH` is `invalid-xml`.
- [ ] **Step 4: Manifest and UI.** Picklists gain `xml`. Aliases: `json-to-xml`, `xml-to-json`, `xml-formatter` (`from=xml`, `to=xml`). Update the pending list, labels, description.
- [ ] **Step 5: Run all checks,** `pnpm openapi:write`, `pnpm e2e`.
- [ ] **Step 6: Commit** `feat(format): XML in Format Studio`.

---

### Task 9: Format Studio: CSV output

**Files:** Create `packages/core/src/format/csv.ts` (+ test); Modify format core, manifest, UI (`ConvertView.svelte`: the formula checkbox, shown only for CSV), messages, pending list

**Interfaces:**
- Produces: `stringifyCsv(value: unknown, options: { escapeFormulas: boolean }): string`; `convertFormat`'s input gains optional `escapeFormulas?: boolean` (default false); `convert.to` gains `'csv'` (not `from`, not `validate`); `convert` input gains `escapeFormulas: v.optional(v.boolean(), false)`; error code `not-tabular`.

- [ ] **Step 1: Write failing tests**

```ts
const csv = (json: string, escapeFormulas = false) => convertFormat({ from: 'json', to: 'csv', text: json, indent: 2, escapeFormulas });
test('header is the union of keys in first-seen order; quoting follows RFC 4180', () => {
  expect(csv('[{"a":1,"b":"x,y"},{"a":2,"c":"q\\"r"}]')).toBe('a,b,c\r\n1,"x,y",\r\n2,,"q""r"');
});
test('line breaks inside a value are quoted', () => {
  expect(csv('[{"a":"l1\\nl2"}]')).toBe('a\r\n"l1\nl2"');
});
test('nested values are written as JSON text; null and missing are empty', () => {
  expect(csv('[{"a":{"b":1},"c":null,"d":[1,2]}]')).toBe('a,c,d\r\n"{""b"":1}",,"[1,2]"');
});
test('big integers keep every digit', () => {
  expect(csv('[{"n":9223372036854775807}]')).toBe('n\r\n9223372036854775807');
});
test('formulas are untouched by default and neutralised on request; numbers never change', () => {
  expect(csv('[{"a":"=1+1","b":-5}]')).toBe('a,b\r\n=1+1,-5');
  expect(csv('[{"a":"=1+1","b":-5,"c":"@x","d":"+1","e":"-x"}]', true)).toBe("a,b,c,d,e\r\n'=1+1,-5,'@x,'+1,'-x");
});
test.each([['an object root', '{"a":1}'], ['a list of scalars', '[1,2]'], ['a list with a nested list', '[[1]]'], ['an empty list', '[]']])('%s is not tabular', (_n, json) => {
  expect(() => csv(json)).toThrow(expect.objectContaining({ code: 'not-tabular' }));
});
test('YAML and TOML sources work', () => {
  expect(convertFormat({ from: 'yaml', to: 'csv', text: '- a: 1\n- a: 2\n', indent: 2, escapeFormulas: false })).toBe('a\r\n1\r\n2');
});
```

- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement** with `papaparse`'s `unparse` (explicit `fields`, `newline: '\r\n'`). Do the formula escaping yourself on string cells only (prefix `'` when the cell starts with `=`, `+`, `-`, `@`, tab or carriage return), so numbers are never touched. Size check through `assertWritable` with a CSV upper bound.
- [ ] **Step 4: Manifest and UI.** Alias `json-to-csv` (`from=json`, `to=csv`); `escapeFormulas` in `urlFields`; the alias e2e spec's parameter map learns the new control; pending list; German labels.
- [ ] **Step 5: Run all checks,** `pnpm openapi:write`, `pnpm e2e`.
- [ ] **Step 6: Commit** `feat(format): CSV output in Format Studio`.

---

### Task 10: SQL formatter (first form-UI tool)

**Files:** `pnpm new-tool sql-format --category data-formats` creates the skeleton; then `packages/core/src/sql/sql.ts` (+ test), `packages/tools/src/tools/sql-format/{schema.ts,tool.ts,tool.test.ts}`, messages, pending list

**Interfaces:**
- Produces: `formatSql(input: { text: string; dialect: SqlDialect; keywordCase: 'preserve' | 'upper' | 'lower'; indent: number }): string`; `SQL_DIALECTS = ['sql', 'postgresql', 'mysql', 'mariadb', 'sqlite', 'transactsql', 'plsql', 'bigquery'] as const` (drop any the installed library version does not support and say so in the report).
- Mode `format`: input `{ text: string ≤ 500_000, dialect = 'sql', keywordCase = 'upper', indent: integer 1..8 = 2 }`, output `{ text }`, `heavy: true`, `urlFields` and `persistFields`: `dialect`, `keywordCase`, `indent`. Alias `sql-prettify` → `format`.

- [ ] **Step 1: Write the failing core test**

```ts
test('formats a statement', () => {
  expect(formatSql({ text: 'select a,b from t where x=1', dialect: 'sql', keywordCase: 'upper', indent: 2 }))
    .toBe('SELECT\n  a,\n  b\nFROM\n  t\nWHERE\n  x = 1');
});
test('keyword case and indent', () => {
  expect(formatSql({ text: 'SELECT a FROM t', dialect: 'sql', keywordCase: 'lower', indent: 4 })).toBe('select\n    a\nfrom\n    t');
  expect(formatSql({ text: 'Select a From t', dialect: 'sql', keywordCase: 'preserve', indent: 2 })).toContain('Select');
});
test('string literals and comments are not altered', () => {
  const out = formatSql({ text: "select 'from  where' as s -- select x\nfrom t", dialect: 'sql', keywordCase: 'upper', indent: 2 });
  expect(out).toContain("'from  where'");
  expect(out).toContain('-- select x');
});
test('empty input gives empty output; unparseable input is a ToolError', () => {
  expect(formatSql({ text: '   ', dialect: 'sql', keywordCase: 'upper', indent: 2 })).toBe('');
  expect(() => formatSql({ text: "select 'unterminated", dialect: 'sql', keywordCase: 'upper', indent: 2 }))
    .toThrow(expect.objectContaining({ code: 'invalid-sql' }));
});
```

If the library's layout for the first test differs in the installed version, keep the test's intent (one clause keyword per line, one column per line, two-space indent) and put the actual output in the report.

- [ ] **Step 2: Run; expect FAIL. Step 3: Implement** with `sql-formatter`; its error message is not passed through if it quotes the input (use a fixed message plus line and column when available).
- [ ] **Step 4: Manifest, messages (en + de) for name, description, mode, the four fields and their options.** No `UI.svelte`: the tool renders through `FormTool`, and the generic e2e driver covers it. Verify in the browser at both base paths.
- [ ] **Step 5: Run all checks,** `pnpm openapi:write`, `pnpm e2e`; check the worker-only rule for the `sql-formatter` chunk in `check-build.ts`.
- [ ] **Step 6: Commit** `feat(tools): SQL formatter`.

---

### Task 11: Diff tool

**Files:** `pnpm new-tool diff --category data-formats --ui custom`; `packages/core/src/diff/{text.ts,json.ts}` (+ tests), manifest, `apps/web/src/tools/diff/{UI.svelte,ChangeList.svelte,UI.test.ts}`, e2e driver, messages, pending list

**Interfaces:**
- Produces:

```ts
export interface TextChange { kind: 'equal' | 'added' | 'removed'; text: string }
export function diffText(input: { before: string; after: string; granularity: 'line' | 'word' | 'char'; ignoreWhitespace: boolean }):
  { changes: TextChange[]; added: number; removed: number; unified: string };
export interface JsonChange { path: string; kind: 'added' | 'removed' | 'changed'; before?: string; after?: string }
export function diffJson(input: { before: string; after: string }): { equal: boolean; changes: JsonChange[]; truncated: boolean };
```

- Modes: `text` (inputs ≤ 500,000 characters each; `granularity` = `'line'`; `ignoreWhitespace` = false; `urlFields`: `granularity`, `ignoreWhitespace`) and `json` (inputs ≤ 500,000 each). Both `heavy: true`. Aliases `text-diff` → `text`, `json-diff` → `json`.

- [ ] **Step 1: Write failing tests**

```ts
test('line diff', () => {
  const r = diffText({ before: 'a\nb\nc\n', after: 'a\nx\nc\n', granularity: 'line', ignoreWhitespace: false });
  expect(r.changes).toEqual([
    { kind: 'equal', text: 'a\n' }, { kind: 'removed', text: 'b\n' }, { kind: 'added', text: 'x\n' }, { kind: 'equal', text: 'c\n' },
  ]);
  expect(r).toMatchObject({ added: 1, removed: 1 });
  expect(r.unified).toMatch(/^-b$/m);
  expect(r.unified).toMatch(/^\+x$/m);
});
test('identical texts', () => {
  expect(diffText({ before: 'same', after: 'same', granularity: 'word', ignoreWhitespace: false }))
    .toMatchObject({ changes: [{ kind: 'equal', text: 'same' }], added: 0, removed: 0, unified: '' });
});
test('whitespace-only differences can be ignored', () => {
  expect(diffText({ before: 'a  b\n', after: 'a b  \n', granularity: 'line', ignoreWhitespace: true })).toMatchObject({ added: 0, removed: 0 });
});
test('astral characters are never split', () => {
  const r = diffText({ before: '👋a', after: '👍a', granularity: 'char', ignoreWhitespace: false });
  expect(r.changes).toEqual([{ kind: 'removed', text: '👋' }, { kind: 'added', text: '👍' }, { kind: 'equal', text: 'a' }]);
});
test('two large unrelated texts are refused, not ground through', () => {
  const lines = (p: string) => Array.from({ length: 30_000 }, (_, i) => `${p}${String(i)}`).join('\n');
  expect(() => diffText({ before: lines('a'), after: lines('b'), granularity: 'line', ignoreWhitespace: false }))
    .toThrow(expect.objectContaining({ code: 'diff-too-large' }));
});

test('JSON diff reports pointers and keeps big integers', () => {
  expect(diffJson({ before: '{"a":1,"b":[1,2],"c":9223372036854775807}', after: '{"a":1,"b":[1,3],"c":9223372036854775808,"d":null}' })).toEqual({
    equal: false, truncated: false,
    changes: [
      { path: '/b/1', kind: 'changed', before: '2', after: '3' },
      { path: '/c', kind: 'changed', before: '9223372036854775807', after: '9223372036854775808' },
      { path: '/d', kind: 'added', after: 'null' },
    ],
  });
});
test('key order and number spelling do not count', () => {
  expect(diffJson({ before: '{"a":1,"b":2.0,"c":1e2}', after: '{"c":100,"b":2,"a":1}' })).toMatchObject({ equal: true, changes: [] });
});
test('pointer escaping, removed keys, type changes, longer lists', () => {
  expect(diffJson({ before: '{"a/b":1,"x~y":[1],"t":1}', after: '{"x~y":[1,2],"t":"1"}' }).changes).toEqual([
    { path: '/a~1b', kind: 'removed', before: '1' },
    { path: '/t', kind: 'changed', before: '1', after: '"1"' },
    { path: '/x~0y/1', kind: 'added', after: '2' },
  ]);
});
test('more than 1000 changes are truncated; invalid JSON names the side', () => {
  const list = (n: number) => JSON.stringify(Array.from({ length: 1500 }, (_, i) => i + n));
  const big = diffJson({ before: list(0), after: list(5000) });
  expect(big.truncated).toBe(true);
  expect(big.changes).toHaveLength(1000);
  expect(() => diffJson({ before: '{', after: '{}' })).toThrow(expect.objectContaining({ code: 'invalid-json', field: 'before' }));
});
```

Changes are ordered by path, compared segment by segment (keys by code unit, list indexes numerically).

- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.** Text: the `diff` package's line, word and character functions with `maxEditLength: 20_000`; a result of `undefined` becomes `diff-too-large`; character diffs work on code points; `unified` comes from the package's patch function with file names `before` and `after`. JSON: parse both sides with the lossless reader of `format/json.ts`, walk both trees, compare numbers by numeric value on their decimal text (no conversion to `number`), values in changes are compact JSON text clipped to 200 characters.
- [ ] **Step 4: Custom UI** (two inputs side by side, stacked below 768 px): text mode shows the change list with added and removed parts marked by a text prefix (`+`, `-`) and colour, plus the unified patch in `OutputPane` with copy and download; JSON mode shows a table (path, change, before, after) and "No differences". Everything is rendered as text. Component tests: main flow and one error flow per mode. Add the e2e driver.
- [ ] **Step 5: Run all checks,** `pnpm openapi:write`, `pnpm e2e`; no sideways page scroll at 375 px with a 5,000-character line.
- [ ] **Step 6: Commit** `feat(tools): text and JSON diff`.

---

### Task 12: Codec: NATO alphabet

**Files:** Create `packages/core/src/codec/nato.ts` (+ test); Modify `packages/core/src/codec/codec.ts`, `packages/tools/src/tools/codec/schema.ts`, `apps/web/src/tools/codec/codecs.ts`, messages, pending list

**Interfaces:**
- Produces: `CodecId` gains `'nato'`.

- [ ] **Step 1: Write the failing test**

```ts
test('encode', () => {
  expect(encodeText('nato', 'Hi 5!')).toBe('Hotel India (space) Five !');
  expect(encodeText('nato', 'ajx')).toBe('Alfa Juliett X-ray');
  expect(encodeText('nato', 'a \n b')).toBe('Alfa (space) Bravo');
  expect(encodeText('nato', '')).toBe('');
  expect(encodeText('nato', 'é')).toBe('é');
});
test('decode', () => {
  expect(decodeText('nato', 'Hotel India (space) Five !')).toBe('HI 5!');
  expect(decodeText('nato', 'alpha  JULIET xray')).toBe('AJX');
  expect(decodeText('nato', 'Hotel hello')).toBe('Hhello');
});
// property: for strings over A–Z, 0–9, `!?.,-` and single spaces, decodeText('nato', encodeText('nato', s)) === s
```

Words: Alfa Bravo Charlie Delta Echo Foxtrot Golf Hotel India Juliett Kilo Lima Mike November Oscar Papa Quebec Romeo Sierra Tango Uniform Victor Whiskey X-ray Yankee Zulu; Zero One Two Three Four Five Six Seven Eight Nine.

- [ ] **Step 2: Run; expect FAIL. Step 3: Implement.** Encoding works per code point; a whitespace run becomes one `(space)`; characters without a code word are kept. Decoding splits on whitespace, matches words case-insensitively, also accepts `Alpha`, `Juliet` and `Xray`, and joins without separators.
- [ ] **Step 4: Manifest and UI.** Picklist gains `nato`; alias `text-to-nato-alphabet` (`encode`, `codec=nato`); label "NATO alphabet" / "NATO-Alphabet"; pending list.
- [ ] **Step 5: Run all checks,** `pnpm openapi:write`, `pnpm e2e`.
- [ ] **Step 6: Commit** `feat(codec): NATO alphabet`.

---

### Task 13: Close-out

**Files:** `tests/e2e/specs/{performance,aliases,i18n}.spec.ts`, `apps/server/src/test/access.test.ts`, `apps/server/src/api/execute.ts`, `docs/api.md`, `packages/core/src/jwt/jwt.ts` (+ test), `README.md`, the roadmap

- [ ] **Step 1: Pending list check.** `PENDING_LEGACY_SLUGS` no longer contains any of: json-prettify, yaml-prettify, json-to-toml, toml-to-json, toml-to-yaml, yaml-to-toml, json-to-xml, xml-to-json, xml-formatter, json-to-csv, sql-prettify, text-diff, json-diff, text-to-nato-alphabet. Add a test that pins the pending count at 60.
- [ ] **Step 2: German aliases (Review Focus 5).** e2e: `/de/json-prettify` and `/de/text-diff` land on the German tool page with the right mode and parameters, at both base paths.
- [ ] **Step 3: Performance specs without wall-clock bounds.** Replace the fixed lower and upper timing bounds with state-based waits (the stale marker appears, then clears; the timeout error code is shown) and keep one generous main-thread stall limit. Run the spec 10 times in a row; all pass.
- [ ] **Step 4: Parked minors from the Milestone 1 final review:**
  - remove the stale comments at `apps/server/src/test/access.test.ts:357` and `apps/server/src/api/execute.ts:160`;
  - `docs/api.md`: correct the sentence claiming the CLI and the web UI word picklist errors identically;
  - `signJwt` rejects a payload nested deeper than 64 levels with the decode path's error code (test first); add the missing test for the verify path's nesting cap.
- [ ] **Step 5: Docs.** README tool table; `docs/adding-a-tool.md` re-read against the final code; roadmap status for 2A set to "done".
- [ ] **Step 6: Full verification on the final tree:** `pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build && pnpm pins:check && pnpm licenses:check`, `pnpm openapi:write` with no diff, `pnpm e2e`. Report the gzip size of every tool UI chunk and of the worker's per-tool chunks.
- [ ] **Step 7: Commit** `chore: close out milestone 2A`.
