# tooly Milestone 2D Implementation Plan: Time, Numbers and Validate

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reach parity for the Time, Numbers and Validate categories (eleven tools, twelve old slugs), and close what the 2C final review parked: seven minor findings and one YAML validity bug.

**Architecture:** As before: a pure function in `packages/core/src/<area>/`, a `schema.ts` + `tool.ts` manifest in `packages/tools`, and the generic form UI. The current time reaches core as an argument (`deps.now()` in the manifest). `stopwatch` is the first tool that exists only in the browser: a custom UI, one mode with `api: false`, and a CLI that says so instead of running it. `math` runs a third-party expression language, so it runs in the worker pool with the dangerous functions removed and its memory use bounded.

**Tech Stack:** unchanged, plus `cronstrue`, `mathjs`, `ibantools`, `libphonenumber-js`, `email-normalizer`.

**Spec:** `docs/superpowers/specs/2026-11-11-tooly-rewrite-design.md`. Roadmap: `docs/superpowers/plans/2026-11-13-tooly-milestone-2-roadmap.md` (section 2D). How tools are built: `docs/adding-a-tool.md`.

## Global Constraints

- **Clean-room, MIT.** Never open, copy or paraphrase it-tools source, tests or translations. Only its URL slugs may be reused. The npm package `email-normalizer` is used as a dependency (the spec allows it); its repository is not a source to read for anything else.
- **Parity only.** Nothing from the spec's "Additions from issues" column (time zones, date arithmetic, bytes and data rates, RAID, cron run times) unless a task names it.
- **Dependencies:** licences MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, 0BSD, CC0-1.0, BlueOak-1.0.0 or Unlicense. Exact pins of the newest version pnpm's 1-day release-age gate accepts. Never add `minimumReleaseAgeExclude`. Deny dependency build scripts. Check each library's current docs (context7, or the installed source) before using its API. `pnpm pins:check` and `pnpm licenses:check` must pass. **The owner approved exactly four licence entries** (2026-11-18), each named in its task: fallbacks for `javascript-natural-sort` and `seedrandom` (Task 8) and for `email-normalizer` (Task 9), and one exception for `ibantools` (Task 9). Any other exception or fallback, any other version of those four packages, and any library a task does not name: stop and ask.
- **No runtime network from browser-side code.** The CSP stays as it is (`default-src 'self'`, no `unsafe-inline`, no `unsafe-eval`, no `wasm-unsafe-eval`). Never weaken the CSP, auth or netguard.
- **Core code is pure:** no DOM, no `Date.now()`, no `new Date()` without an argument, no `Math.random()`. A function that needs the current time takes `now: Date`.
- **One answer everywhere.** The browser, the API and the CLI must give the same output for the same input, so nothing in core reads the machine's time zone or locale: dates are read and written in UTC, and locale-dependent APIs get the fixed locale `'en'`.
- **TDD:** failing test first, watch it fail for the right reason, then implement. Expected values in this plan that are a library's exact output (cron descriptions, phone formats, IBAN parts) were produced with the versions named under "Calls made while planning"; if the pinned version disagrees, keep the test's intent, use the real value and list it under Deviations. Never bend the code to a wrong value.
- **Errors:** `ToolError` with a stable kebab-case `code` and the field name; never a bare `Error` for something a user can cause. Messages never contain any part of an input. Library error texts are never passed on (cronstrue and mathjs quote the input in theirs).
- **Bounds:** every string and number in an input schema is bounded. A cost that is not linear in the input gets a bound counted in input units. A writer computes its output length before building and refuses above `MAX_WRITTEN_LENGTH` with `output-too-large` (`assertWithinLimit`).
- **Server load:** a mode that is not `heavy` runs on the server's main thread and cannot be interrupted. Every new non-heavy API mode gets a row in `apps/server/src/test/inlineBudget.test.ts` with its costliest accepted input (1 s budget, expected status 200). A mode that can exceed about 100 ms is `heavy: true`.
- **Privacy:** fields that hold personal data (IBAN, phone number, email addresses) are in neither `urlFields` nor `persistFields`.
- **i18n:** every new message exists in `en.json` and `de.json` with a real German translation; no `[TODO de]` left. Tool descriptions never say where a tool runs.
- **Per task, before commit:** `pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build`; `pnpm openapi:write` when a manifest changed; `pnpm e2e` (the full run, not one spec) when a tool or UI changed. A new library gets a `LIBRARIES` marker in `apps/web/scripts/check-build.ts` (grep the built worker chunk for it first). A taken-over slug leaves `PENDING_LEGACY_SLUGS` and the pinned pending count in `legacySlugs.test.ts` drops with it (34 at the start of this plan, 22 at the end).
- **Shared files:** never run a file-wide search-and-replace on `apps/web/messages/*.json`, `README.md` or a snapshot; edit only your own tool's lines and read the removed lines of your diff before committing. `rm`, `mv` and `cp` are interactive in this shell: use `command rm` etc. Wrap long commands in `caffeinate -is`. Leave no process running.
- **Tests do not assert wall-clock time** except where a task says so, and then with a bound at least ten times the measured value.
- **Formatting:** Prettier, 120 characters. Comments explain why.
- **Commits:** conventional-commit style, at least one per task, on branch `milestone-2d`. No AI attribution lines (the commit hook rejects them). Never commit `.superpowers/`, `dist/` or Playwright output. Never push.

## Calls made while planning (please check)

Library versions checked on 2026-11-18: cronstrue 3.41.0 (MIT), mathjs 15.2.0 (Apache-2.0), ibantools 4.5.4, libphonenumber-js 1.13.16 (MIT), email-normalizer 1.0.0 (MIT).

| Call | Why | Cost if wrong |
|---|---|---|
| The PDF signature checker is not in 2D (owner's choice); `pdf-signature-checker` stays pending | No maintained browser-safe library verifies PDF signatures; it needs its own plan (pkijs plus an own `/ByteRange` reader) | Parity is one tool short until that plan is done |
| Dates: no library; the platform's `Date`, UTC only, years 0001 to 9999 | Node 24 (the image) has no `Temporal`; with UTC only, `Date` covers every format of the old tool | No local time. Time zones are Milestone 3 and will want Temporal or a polyfill then |
| A date without an offset (`2026-11-18 12:00`) is read as UTC | The same input must give the same answer in the browser, the API and the CLI | Users who mean local time are off by their offset; the page says "UTC" next to the field |
| Timestamps in `auto` are told apart by their digit count (up to 11: seconds, 12 to 14: milliseconds, 15 to 17: microseconds, 18 to 20: nanoseconds) | The spec's regression case: microsecond timestamps must convert | A seconds value beyond the year 5138 is read as milliseconds |
| `cron` has one mode, `explain`, in English; no `build` mode and no run times | The old page turned an expression into a sentence. A builder is a form that joins five fields; run times need a time zone | The roadmap's `build` is dropped; German pages show an English sentence |
| Cron errors are one fixed text | cronstrue's messages quote the expression | Users do not see which field is wrong |
| `stopwatch` has a mode that does nothing (`api: false`); the CLI refuses such modes with `browser-only` | The contract wants a mode; six tools in 2E need the same pattern | A wart in the mode list of the CLI |
| Temperature offers eight scales and rounds to six decimals; percentage is one mode with three operations | Parity; six decimals hide binary noise (`0.1 + 0.2`) | Results beyond six decimals are lost |
| Base conversion and Roman numerals are own code (BigInt, about 30 lines each) | No library does arbitrary-base BigInt with a 64-character alphabet; Roman numerals are twenty lines | Own code to maintain |
| Digits for bases 37 to 64 are `0-9 a-z A-Z + /` | The usual extension of the base-36 alphabet | Not the Base64 alphabet order; the page says so |
| `math`: mathjs with all number types, matrix and range construction capped at 10,000 elements, one fixed error text | An expression like `1:1e8` ran a test process out of memory; mathjs messages quote the input | Large matrices are refused; users do not see mathjs's reason |
| An invalid IBAN or phone number is a result (`valid: false`), not an error; text that is no number at all is an error | The tool's job is to say whether it is valid | API callers must read `valid`, not the status code |
| Phone: the default country is typed as a two-letter code, not chosen from a list | A list needs about 250 labels in two languages | Less convenient than a select |
| Emails: one address per line; an invalid line gives an empty output line | Line numbers of input and output stay aligned | The user has to count to find the bad line; `invalid` says how many |

## Review Focus

Inputs the spec implies and that no existing test covers. Each has a test in the task named.

1. **Dates that do not exist or are ambiguous** (`2026-02-30`, `2026-11-18T25:00`, a 16-digit timestamp, an Excel serial below 61, `0000-01-01`). Expected: `invalid-date` or `out-of-range`, never a silently shifted day. → Task 3.
2. **Math expressions that eat memory or call out** (`1:1e8`, `ones(3000,3000)`, `import({})`, `f(x)=f(x); f(1)`, `cos.constructor("return 1")()`). Expected: a clean error, the server still answering, the browser tab still working. → Task 8.
3. **Numbers as people paste them into the base converter** (`0xff`, `1_000`, `-0`, `FF` in base 16, a 1,000-digit value, `z` in base 10). Expected: `invalid-digit` for a foreign character, exact results at any size, no `-0`. → Task 7.
4. **IBANs and phone numbers with spaces, lower case, a wrong check digit, or no country.** Expected: the same result with and without spaces; `valid: false` with a reason for a wrong check digit; `invalid-phone` only for text that is no number. → Tasks 9 and 10.
5. **A stopwatch left running in a background tab.** Expected: the display is right after the tab returns (elapsed time is computed from the clock, never summed from ticks). → Task 6.

## File Structure

```
packages/core/src/
  format/yval.ts                 Task 2: unresolved aliases before "unrepresentable"
  time/{instant.ts,datetime.ts,eta.ts}   parseInstant; convertDate; estimateEta
  cron/cron.ts                   explainCron
  units/{temperature.ts,percentage.ts}
  base/base.ts                   convertBase
  roman/roman.ts                 toRoman, fromRoman
  math/math.ts                   evaluateMath
  iban/iban.ts                   checkIban
  email/email.ts                 normalizeEmails
  phone/phone.ts                 parsePhone
packages/tools/src/tools/{date-time,cron,eta,stopwatch,units,base,roman,math,iban,email-normalize,phone}/{schema.ts,tool.ts,tool.test.ts}
apps/web/src/tools/stopwatch/{UI.svelte,elapsed.ts,elapsed.test.ts,UI.test.ts}
packages/cli/src/run.ts          Task 6: refuse api:false modes
apps/server/src/build/licenseFallbacks.ts, scripts/license-exceptions.json   the four approved entries
```

Every tool is created with `pnpm new-tool <slug> --category time|numbers|validate` (plus `--ui custom` for `stopwatch`); the generated core folder is renamed to the path above and the export in `packages/core/src/index.ts` updated, as `docs/adding-a-tool.md` describes.

---

### Task 1: Clean-up parked by the 2C final review

The findings are written out in `.superpowers/sdd/2026-11-16-tooly-milestone-2c-network-text/final-rereview.md` (R1 to R7, with file and line); read that section first.

**Files:**
- Modify: `apps/web/src/tools/regex/matchTable.ts` (+ test), `eslint.config.js`, `scripts/eslint-guards.test.ts`, `apps/server/src/test/inlineBudget.test.ts`, `apps/server/src/test/pool.test.ts`, `docs/security-model.md`

- [ ] **Step 1 (R4): Write the failing test.** The match table renders at most 2,000 group cells in total; for the pattern `'()'.repeat(500)` against 1,000 matches it renders the first matches whose cells fit and one line saying how many matches are not shown. Run; expect FAIL. Implement; the existing character bound stays.
- [ ] **Step 2 (R5): Lint.** Add cases to `eslint-guards.test.ts` first: a production file importing `./testing`, `./testing.js`, `../testSupport.js`, a dynamic `import('@tooly/tools/testing')`, and the same static import in an `.astro` file are each reported. Then extend the rule.
- [ ] **Step 3 (R1 to R3): Inline budget test.** Each row states the status it expects (200 unless the row says why not) and the test asserts it; the three rows named in R2 use the costlier inputs named there; the completeness check also covers inline modes served only on `/internal/tools`.
- [ ] **Step 4 (R6, R7):** correct the sentence in `docs/security-model.md` (lines 264 to 268) so it says which writers check their output and which are bounded by their input; replace the wall-clock assertions R7 names with ones that do not depend on machine speed (order of events, or a bound ten times the measured value).
- [ ] **Step 5: Run all checks and `pnpm e2e`. Step 6: Commit** `chore: close the minor findings parked by the 2C review` (one commit per finding is fine).

---

### Task 2: An unresolved YAML alias is invalid

`validateFormat('yaml', …)` answers `{ valid: true }` for a document that has an unresolved alias and also a collection used as a key, or keys that collide once written as JSON (`1` and `"1"`). `inspectDocument` (`packages/core/src/format/yval.ts`) throws `unrepresentable` before the alias is looked at.

**Files:**
- Modify: `packages/core/src/format/yval.ts` (and `yaml.ts` if the order of checks lives there)
- Test: `packages/core/src/format/yaml.keys.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
test.each(['*y : 1\n&x [1]: 2\n', '? 1\n: *y\n? "1"\n: 1\n', '1: *y\n"1": 2\n'])('%j has an unresolved alias', (text) => {
  const result = validateFormat('yaml', text);
  expect(result.valid).toBe(false);
  expect(result.errors[0]?.message).toMatch(/^Unresolved alias/);
});
test('the same documents with the anchor defined stay as they were', () => {
  // A collection key or a 1/"1" collision is valid YAML that JSON cannot hold: valid, and refused only by convert.
  expect(validateFormat('yaml', '&y a: 0\n*y : 1\n&x [1]: 2\n').valid).toBe(true);
});
```

Take the exact shape of the result (`errors`, the message text) from the existing alias tests in the same file.

- [ ] **Step 2: Run; expect FAIL** (`valid` is `true`). **Step 3: Implement:** resolve aliases (or collect the library's alias errors) before a collision or a collection key becomes `unrepresentable`. The equivalence property of Task 10 in 2C must still pass, with its allowance unchanged.
- [ ] **Step 4:** Say in the report whether the bug predates 2C: read `git show 75761ca:packages/core/src/format/yval.ts` (main before 2C) next to the current file; do not check out another commit.
- [ ] **Step 5: Run all checks. Step 6: Commit** `fix(format): report an unresolved YAML alias before unrepresentable keys`.

---

### Task 3: Date and time converter

**Files:** `pnpm new-tool date-time --category time`; `packages/core/src/time/{instant.ts,datetime.ts}` (+ tests), manifest, messages, pending list, `inlineBudget.test.ts`, README (Known limits)

**Interfaces:**
- Produces:

```ts
// instant.ts
/** Reads `YYYY-MM-DD`, or date and time separated by `T` or one space, with seconds and up to nine fraction digits
 *  optional, and `Z` or `±HH:MM` optional (none means UTC). Throws invalid-date or out-of-range on `field`. */
export function parseInstant(text: string, field: string): Date;
// datetime.ts
export type DateFormat = 'iso' | 'unix-s' | 'unix-ms' | 'unix-us' | 'unix-ns' | 'rfc7231' | 'objectid' | 'excel';
export interface DateFormats {
  detected: DateFormat | 'now';
  iso: string; iso9075: string; rfc7231: string;
  unixSeconds: number; unixMs: number;
  objectId: string;            // the 4-byte timestamp followed by sixteen zeros
  excel: number | null;        // null before 1900-03-01, where Excel's calendar is wrong
}
export function convertDate(input: { value: string; from: DateFormat | 'auto' }, now: Date): DateFormats;
```

- Mode `convert`: input `{ value ≤ 64 = '', from = 'auto' }`, `urlFields`: both, `persistFields`: `from`, `runsOn: 'browser'`. `run` passes `deps.now()`. Alias `date-converter`. The mode's `example` has a value (an empty value gives the current time, which no contract test can compare).
- Rules: `value` is trimmed; empty means `now` (`detected: 'now'`, whatever `from` says). `auto`: an optional `-` and digits only → by digit count as in the calls table; digits with a decimal point → `unix-s`; 24 hex digits → `objectid`; then `iso`; then `rfc7231`; else `invalid-date`. `excel` is never guessed. A `unix-s` value may carry up to nine fraction digits; everything below a millisecond is dropped (toward zero for positive, floor for negative: use integer arithmetic on BigInt, never `parseFloat`). Excel serials are days since 1899-12-30 and accepted from 61 to 2,958,465.999999. An instant outside 0001-01-01T00:00:00Z to 9999-12-31T23:59:59.999Z is `out-of-range`. `objectId` is `''` for instants before 1970 or after 2106-02-07T06:28:15Z, which four bytes of seconds cannot hold.
- Error codes: `invalid-date`, `out-of-range` (both on field `value`).

- [ ] **Step 1: Write the failing tests**

```ts
const NOW = new Date('2026-11-18T12:34:56.789Z');
const run = (value: string, from: DateFormat | 'auto' = 'auto') => convertDate({ value, from }, NOW);
const full: DateFormats = {
  detected: 'iso', iso: '2026-11-18T12:34:56.789Z', iso9075: '2026-11-18 12:34:56', rfc7231: 'Wed, 18 Nov 2026 12:34:56 GMT',
  unixSeconds: 1_795_005_296, unixMs: 1_795_005_296_789, objectId: '6afd9b700000000000000000', excel: 46_344.524268,
};
test('every format, and the empty value', () => {
  expect(run('2026-11-18T12:34:56.789Z')).toEqual(full);
  expect(run('  ')).toEqual({ ...full, detected: 'now' });
  expect(run('', 'excel')).toMatchObject({ detected: 'now' });
});
test.each([
  ['2026-11-18T13:34:56.789+01:00', 'iso'], ['2026-11-18 12:34:56.789', 'iso'], ['1795005296789', 'unix-ms'],
  ['1795005296789000', 'unix-us'], ['1795005296789000000', 'unix-ns'], ['1795005296.789999999', 'unix-s'],
])('%j is read as %s', (value, detected) => {
  expect(run(value)).toEqual({ ...full, detected });
});
test('other spellings', () => {
  expect(run('1795005296')).toMatchObject({ detected: 'unix-s', iso: '2026-11-18T12:34:56.000Z' });
  expect(run('2026-11-18')).toMatchObject({ iso: '2026-11-18T00:00:00.000Z' });
  expect(run('2026-11-18T12:34')).toMatchObject({ iso: '2026-11-18T12:34:00.000Z' });
  expect(run('Wed, 18 Nov 2026 12:34:56 GMT')).toMatchObject({ detected: 'rfc7231', unixSeconds: 1_795_005_296 });
  expect(run('6afd9b70aaaaaaaaaaaaaaaa')).toMatchObject({ detected: 'objectid', iso: '2026-11-18T12:34:56.000Z' });
  expect(run('45351', 'excel')).toMatchObject({ detected: 'excel', iso: '2024-02-29T00:00:00.000Z', excel: 45_351 });
  expect(run('-1')).toMatchObject({ iso: '1969-12-31T23:59:59.000Z', objectId: '' });
  expect(run('-0.5', 'unix-s')).toMatchObject({ unixMs: -500, unixSeconds: -1 });
  expect(run('1899-12-31')).toMatchObject({ excel: null });
  expect(run('1700000000123456')).toMatchObject({ detected: 'unix-us', iso: '2023-11-14T22:13:20.123Z' });   // the spec's regression case
});
test.each([
  ['2026-02-30', 'invalid-date'], ['2026-11-18T25:00', 'invalid-date'], ['2026-11-18T12:34:56+25:00', 'invalid-date'],
  ['2026-1-8', 'invalid-date'], ['Thu, 18 Nov 2026 12:34:56 GMT', 'invalid-date'], ['tomorrow', 'invalid-date'],
  ['1e3', 'invalid-date'], ['0000-01-01', 'out-of-range'], ['999999999999999999999', 'invalid-date'],
  ['-62135596801', 'out-of-range'],
])('%j is refused with %s', (value, code) => {
  expect(() => run(value)).toThrow(expect.objectContaining({ code, field: 'value' }));
});
test('a chosen format is not second-guessed', () => {
  expect(() => run('60', 'excel')).toThrow(expect.objectContaining({ code: 'out-of-range' }));
  expect(() => run('2026-11-18', 'unix-s')).toThrow(expect.objectContaining({ code: 'invalid-date' }));
  // 13 digits would be milliseconds in auto; as seconds they are the year 56,884.
  expect(() => run('1795005296789', 'unix-s')).toThrow(expect.objectContaining({ code: 'out-of-range' }));
  expect(() => run('253402300800', 'unix-s')).toThrow(expect.objectContaining({ code: 'out-of-range' }));   // 10000-01-01
});
```

Property (fast-check, integers of milliseconds inside the range): `run(String(ms), 'unix-ms').iso` read back with `run(iso).unixMs` is `ms`, and `rfc7231` read back gives the same second.

- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.** Match the text with anchored patterns, build the instant with `Date.UTC` and compare the parts read back (`getUTCDate` etc.) to refuse dates that do not exist; never hand user text to `Date.parse`. Years below 100 need `setUTCFullYear` (`Date.UTC` maps them to 19xx). RFC 7231: the fixed form only, with the weekday checked against the date.
- [ ] **Step 4: Manifest, messages** (the field label of `value` says "UTC unless an offset is given"; option labels for the eight formats and `auto`), alias, pending list, inline budget row, README Known limits (UTC only; years 1 to 9999; sub-millisecond digits are dropped).
- [ ] **Step 5: Run all checks,** `pnpm openapi:write`, `pnpm e2e`. **Step 6: Commit** `feat(tools): date and time converter`.

---

### Task 4: Cron expressions

**Files:** `pnpm new-tool cron --category time`; `packages/core/src/cron/cron.ts` (+ test), `packages/core/package.json` (`cronstrue`), manifest, messages, pending list, `check-build.ts`, `inlineBudget.test.ts`, README (Known limits)

**Interfaces:**
- Produces: `explainCron(input: { expression: string; verbose: boolean; use24h: boolean; daysStartAtZero: boolean }): string`.
- Mode `explain`: input `{ expression ≤ 200, verbose = false, use24h = true, daysStartAtZero = true }`, output `{ description }`, `urlFields`: all four; `persistFields`: the three options. Alias `crontab-generator`.
- Error code `invalid-cron` (field `expression`), message exactly `The expression is not a valid cron expression.`

- [ ] **Step 1: Write the failing test**

```ts
const base = { verbose: false, use24h: true, daysStartAtZero: true };
test.each([
  ['*/5 * * * *', base, 'Every 5 minutes'],
  ['0 9 * * 1-5', base, 'At 09:00, Monday through Friday'],
  ['0 9 * * 1-5', { ...base, use24h: false }, 'At 09:00 AM, Monday through Friday'],
  ['30 4 1 * *', { ...base, verbose: true }, 'At 04:30, on day 1 of the month'],
  ['0 0 * * 1', base, 'At 00:00, only on Monday'],
  ['0 0 * * 1', { ...base, daysStartAtZero: false }, 'At 00:00, only on Sunday'],
  ['*/10 * * * * *', base, 'Every 10 seconds'],
  ['  @daily ', base, 'At 00:00'],
])('%j', (expression, options, description) => {
  expect(explainCron({ expression, ...options })).toBe(description);
});
test.each(['', 'not a cron', '* * * *', 'a b c d e', '99 * * * *', '* * * * * 2026 9', '<b>x</b> * * * *'])('%j is invalid, and the message does not quote it', (expression) => {
  expect(() => explainCron({ expression, ...base })).toThrow(expect.objectContaining({
    code: 'invalid-cron', field: 'expression', message: 'The expression is not a valid cron expression.' }));
});
```

- [ ] **Step 2: Run; expect FAIL. Step 3: Implement** with `cronstrue` (`toString` with `verbose`, `use24HourTimeFormat`, `dayOfWeekStartIndexZero`, `throwExceptionOnParseError: true`, locale `en`; import the entry without the other locales). Every exception becomes `invalid-cron`. If the library describes an input from the invalid list instead of throwing, say so under Deviations and keep the test for the others; do not write a cron parser.
- [ ] **Step 4: Measure** the slowest accepted expression you can build in 200 characters (long lists such as `1,2,3,…` in every field); it goes in the inline budget test. Above 100 ms, make the mode `heavy` and report.
- [ ] **Step 5: Manifest, messages, alias, pending list,** `LIBRARIES` marker; `check-build.ts`: no other cronstrue locale is in any chunk (pick a word from the German locale file as the marker). README Known limits: the description is English; five to seven fields.
- [ ] **Step 6: Run all checks,** `pnpm openapi:write`, `pnpm e2e`. **Step 7: Commit** `feat(tools): cron expression explainer`.

---

### Task 5: ETA calculator

**Files:** `pnpm new-tool eta --category time`; `packages/core/src/time/eta.ts` (+ test), manifest, messages, pending list, `inlineBudget.test.ts`

**Interfaces:**
- Consumes: `parseInstant` (Task 3).
- Produces:

```ts
export type EtaUnit = 'seconds' | 'minutes' | 'hours' | 'days';
export function estimateEta(
  input: { total: number; amount: number; span: number; unit: EtaUnit; start: string }, now: Date,
): { durationMs: number; duration: string; end: string };
```

- Mode `calculate`: "`amount` items are done every `span` `unit`; when are `total` items done?" Input `{ total: number > 0 and ≤ 1e12, amount: number > 0 and ≤ 1e12, span: number > 0 and ≤ 1e6 = 1, unit = 'minutes', start ≤ 64 = '' }` (empty start means now); `urlFields`: all; `persistFields`: `unit`. Alias `eta-calculator`. The example has a start.
- `durationMs` is rounded up to a whole millisecond. `duration` is English and fixed: the non-zero parts of days, hours, minutes and seconds (`2d 3h 4m 5s`), seconds with up to three decimals, `0s` for nothing. `end` is ISO 8601 in UTC. Error codes: `invalid-date` (field `start`, from `parseInstant`), `out-of-range` (field `total`) when the end lies after the year 9999.

- [ ] **Step 1: Write the failing test**

```ts
const NOW = new Date('2026-11-18T12:00:00.000Z');
const base = { total: 186, amount: 3, span: 5, unit: 'minutes' as const, start: '2026-11-18T08:00:00Z' };
test('eta', () => {
  expect(estimateEta(base, NOW)).toEqual({ durationMs: 18_600_000, duration: '5h 10m', end: '2026-11-18T13:10:00.000Z' });
  expect(estimateEta({ ...base, start: '' }, NOW).end).toBe('2026-11-18T17:10:00.000Z');
  expect(estimateEta({ ...base, total: 1, amount: 3, span: 1, unit: 'seconds' }, NOW)).toMatchObject({ durationMs: 334, duration: '0.334s' });
  expect(estimateEta({ ...base, total: 100, amount: 1, span: 1, unit: 'days' }, NOW)).toMatchObject({ duration: '100d', end: '2027-02-26T08:00:00.000Z' });
  expect(estimateEta({ ...base, total: 90_061, amount: 1, span: 1, unit: 'seconds' }, NOW).duration).toBe('1d 1h 1m 1s');
  expect(() => estimateEta({ ...base, total: 1e12, amount: 1, span: 1e6, unit: 'days' }, NOW)).toThrow(expect.objectContaining({ code: 'out-of-range', field: 'total' }));
  expect(() => estimateEta({ ...base, start: 'soon' }, NOW)).toThrow(expect.objectContaining({ code: 'invalid-date', field: 'start' }));
});
```

- [ ] **Step 2: Run; expect FAIL. Step 3: Implement. Step 4: Manifest, messages, alias, pending list, inline budget row.**
- [ ] **Step 5: Run all checks,** `pnpm openapi:write`, `pnpm e2e`. **Step 6: Commit** `feat(tools): ETA calculator`.

---

### Task 6: Stopwatch, and modes that exist only in the browser

The first tool with nothing to compute on a server. It sets the pattern for six tools in 2E (`keycode`, `device-info`, `camera`, `rich-text`, `benchmark`, `emoji`).

**Files:** `pnpm new-tool stopwatch --category time --ui custom`; manifest, `apps/web/src/tools/stopwatch/{UI.svelte,elapsed.ts,elapsed.test.ts,UI.test.ts}`, `packages/cli/src/run.ts` (+ test), messages, `tests/e2e/drivers.ts`, pending list, `docs/adding-a-tool.md`
The generated core folder is deleted and its export removed (the tool has no core code); if the generator's tests require a core file, keep a file with one line of explanation and report it.

**Interfaces:**
- Mode `run`: input `v.object({})`, output `v.object({})`, `example: {}`, `api: false`, `runsOn: 'browser'`, `run: () => ({})`. Alias `chronometer`.
- Produces (web only; the main thread may not import core):

```ts
// elapsed.ts
/** `MM:SS.mmm`, and `H:MM:SS.mmm` from one hour on; negative or non-finite input counts as 0. */
export function formatElapsed(milliseconds: number): string;
```

- CLI: `tooly <tool> <mode>` for a mode with `api: false` prints `This mode only works in the web app.` to stderr and exits with the code other usage errors use; error code `browser-only` in `--json` output if the CLI has one for errors. `tooly list` is unchanged.

- [ ] **Step 1: Write the failing tests.** `elapsed.test.ts`: `0` → `00:00.000`; `61_234` → `01:01.234`; `3_600_000` → `1:00:00.000`; `359_999_999` → `99:59:59.999`; `-5` and `NaN` → `00:00.000`; `1.9` → `00:00.001` (floor). `UI.test.ts`, with the clock injected as a prop or module parameter `now: () => number` (never the real clock): start, advance the fake clock by 1,500 ms and one frame → the display shows `00:01.500`; stop, advance → unchanged; start again, advance 500 ms → `00:02.000`; lap twice → two rows with lap time and total; reset → `00:00.000`, no laps, and reset is disabled while nothing was measured; advancing the fake clock by an hour with no frame in between and then one frame shows `1:00:0…` (elapsed time comes from the clock, not from counting frames). CLI test: the fixture registry's `hidden` mode is refused as above, and a real `api: true` mode still runs.
- [ ] **Step 2: Run; expect FAIL. Step 3: Implement.** The display updates with `requestAnimationFrame` only while running; the frame loop is cancelled on stop and on unmount. Start/stop, lap and reset are real buttons with labels; the time is in an element with `role="timer"` and no live announcements per frame (`aria-live="off"`). At most 1,000 laps (the lap button is disabled then). Nothing is stored and nothing goes to the URL.
- [ ] **Step 4: Check what an `api: false` mode already gets right** and fix what it does not, with a test each: no route under `/api/v1` and none in the OpenAPI snapshot; no "Use via API" tab; the e2e smoke test drives it through a driver that starts and stops the stopwatch and returns the timer element.
- [ ] **Step 5: Messages, alias, pending list.** `docs/adding-a-tool.md`: a short section "A tool that only works in the browser" describing this pattern.
- [ ] **Step 6: Run all checks,** `pnpm openapi:write` (expect no diff), `pnpm e2e`. **Step 7: Commit** `feat(tools): stopwatch`.

---

### Task 7: Units, base converter and Roman numerals

Three small tools of plain arithmetic.

**Files:** `pnpm new-tool units --category numbers`, `pnpm new-tool base --category numbers`, `pnpm new-tool roman --category numbers`; `packages/core/src/units/{temperature.ts,percentage.ts}`, `packages/core/src/base/base.ts`, `packages/core/src/roman/roman.ts` (+ tests), manifests, messages, pending list, `inlineBudget.test.ts`
If the generator refuses the slug `base` (its identifier clashes), stop and report; do not pick another slug.

**Interfaces:**
- Produces:

```ts
export const TEMPERATURE_SCALES = ['kelvin', 'celsius', 'fahrenheit', 'rankine', 'delisle', 'newton', 'reaumur', 'romer'] as const;
export type TemperatureScale = (typeof TEMPERATURE_SCALES)[number];
export function convertTemperature(input: { value: number; from: TemperatureScale }): Record<TemperatureScale, number>;
export function percentage(input: { operation: 'of' | 'ratio' | 'change'; a: number; b: number }): number;
export function convertBase(input: { value: string; from: number; to: number; uppercase: boolean }):
  { binary: string; octal: string; decimal: string; hex: string; base64: string; custom: string };
export function toRoman(value: number): string;
export function fromRoman(text: string): number;
```

- `units` modes: `temperature` (input `{ value: number −1e12..1e12, from = 'celsius' }`, output the eight numbers, `urlFields` both, `persistFields`: `from`; alias `temperature-converter`) and `percentage` (input `{ operation = 'of', a: number −1e15..1e15, b: same }`, output `{ result }`, `urlFields`: all; alias `percentage-calculator`). `of`: `a` percent of `b`. `ratio`: `a` is what percent of `b`. `change`: the change from `a` to `b` in percent. Every result is rounded to six decimals, and `-0` becomes `0`.
- `base` mode `convert`: input `{ value: 1..1,000 characters, from: integer 2..64 = 10, to: integer 2..64 = 36, uppercase = false }`, `urlFields`: all; `persistFields`: `to`, `uppercase`. Alias `base-converter`. Digits: `0-9a-z` up to base 36, read without regard to case; bases 37 to 64 use `0-9a-zA-Z+/` and are case-sensitive. `value` is trimmed and may start with `-`. `uppercase` applies to outputs of base 36 or less. `custom` is the value in base `to`.
- `roman` modes: `to-roman` (input `{ value: integer 1..3999 }`, output `{ roman }`) and `from-roman` (input `{ roman: 1..15 characters }`, output `{ value }`), `urlFields` on both. One alias `roman-numeral-converter` → `to-roman`.
- Error codes: `below-absolute-zero` (field `value`), `division-by-zero` (`ratio`: field `b`; `change`: field `a`), `invalid-digit` (field `value`; also for an empty value or a lone `-`), `invalid-roman` (field `roman`; anything but the one canonical spelling, in either case).

- [ ] **Step 1: Write the failing tests**

```ts
test('temperature', () => {
  expect(convertTemperature({ value: 0, from: 'celsius' })).toEqual({ kelvin: 273.15, celsius: 0, fahrenheit: 32, rankine: 491.67, delisle: 150, newton: 0, reaumur: 0, romer: 7.5 });
  expect(convertTemperature({ value: 100, from: 'celsius' })).toEqual({ kelvin: 373.15, celsius: 100, fahrenheit: 212, rankine: 671.67, delisle: 0, newton: 33, reaumur: 80, romer: 60 });
  expect(convertTemperature({ value: -40, from: 'fahrenheit' }).celsius).toBe(-40);
  expect(convertTemperature({ value: 0, from: 'kelvin' })).toMatchObject({ celsius: -273.15, fahrenheit: -459.67, rankine: 0, delisle: 559.725 });
  expect(convertTemperature({ value: 98.6, from: 'fahrenheit' }).celsius).toBe(37);
  for (const [value, from] of [[-0.01, 'kelvin'], [-273.16, 'celsius'], [559.73, 'delisle'], [-0.01, 'rankine']] as const)
    expect(() => convertTemperature({ value, from })).toThrow(expect.objectContaining({ code: 'below-absolute-zero', field: 'value' }));
});
test('percentage', () => {
  expect(percentage({ operation: 'of', a: 15, b: 200 })).toBe(30);
  expect(percentage({ operation: 'ratio', a: 30, b: 200 })).toBe(15);
  expect(percentage({ operation: 'change', a: 200, b: 150 })).toBe(-25);
  expect(percentage({ operation: 'ratio', a: 1, b: 3 })).toBe(33.333333);
  expect(percentage({ operation: 'of', a: 0.1, b: 0.2 })).toBe(0.0002);
  expect(Object.is(percentage({ operation: 'of', a: -0, b: 5 }), 0)).toBe(true);
  expect(() => percentage({ operation: 'ratio', a: 1, b: 0 })).toThrow(expect.objectContaining({ code: 'division-by-zero', field: 'b' }));
  expect(() => percentage({ operation: 'change', a: 0, b: 1 })).toThrow(expect.objectContaining({ code: 'division-by-zero', field: 'a' }));
});
const b = (value: string, from = 10, to = 36, uppercase = false) => convertBase({ value, from, to, uppercase });
test('base', () => {
  expect(b('255')).toEqual({ binary: '11111111', octal: '377', decimal: '255', hex: 'ff', base64: '3/', custom: '73' });
  expect(b(' FF ', 16, 2, true)).toMatchObject({ decimal: '255', hex: 'FF', custom: '11111111' });
  expect(b('-255', 10, 2)).toMatchObject({ binary: '-11111111', hex: '-ff' });
  expect(b('-0')).toMatchObject({ decimal: '0', binary: '0' });
  expect(b('18446744073709551616')).toMatchObject({ hex: '10000000000000000' });
  expect(b('3/', 64, 10).decimal).toBe('255');
  expect(b('a', 62, 10).decimal).toBe('10');
  expect(b('A', 62, 10).decimal).toBe('36');
  expect(b('9'.repeat(1_000), 10, 2).binary.length).toBeGreaterThan(3_000);
  for (const [value, from] of [['0xff', 16], ['1_000', 10], ['z', 10], ['2', 2], ['', 10], ['-', 10], ['1.5', 10], ['+', 62], ['1 0', 10]] as const)
    expect(() => b(value, from)).toThrow(expect.objectContaining({ code: 'invalid-digit', field: 'value' }));
});
test('roman', () => {
  expect([1, 4, 9, 14, 40, 90, 400, 1994, 2026, 3999].map(toRoman)).toEqual(['I', 'IV', 'IX', 'XIV', 'XL', 'XC', 'CD', 'MCMXCIV', 'MMXXVI', 'MMMCMXCIX']);
  expect(fromRoman(' mcmxciv ')).toBe(1994);
  for (let n = 1; n <= 3999; n++) expect(fromRoman(toRoman(n))).toBe(n);
  for (const text of ['', 'IIII', 'IM', 'VX', 'MMMM', 'ABC', 'I I', 'XIIX'])
    expect(() => fromRoman(text)).toThrow(expect.objectContaining({ code: 'invalid-roman', field: 'roman' }));
});
```

Property (fast-check): for any BigInt and any two bases, converting there and back gives the same decimal string.

- [ ] **Step 2: Run; expect FAIL. Step 3: Implement.** Temperature goes through kelvin; the absolute-zero check is made on the kelvin value before rounding. `base`: BigInt arithmetic; `fromRoman` accepts a text exactly when `toRoman` of its value gives it back.
- [ ] **Step 4: Manifests, messages** (scale names, operation labels; the `base` description names the 64-digit alphabet), aliases, pending list (four slugs), inline budget rows (the 1,000-digit value from base 64 to base 2).
- [ ] **Step 5: Run all checks,** `pnpm openapi:write`, `pnpm e2e`. **Step 6: Commit** `feat(tools): units`, `feat(tools): base converter`, `feat(tools): Roman numerals`.

---

### Task 8: Math evaluator

The riskiest task of this plan: the input is a program in mathjs's expression language.

**Files:** `pnpm new-tool math --category numbers`; `packages/core/src/math/math.ts` (+ test), `packages/core/package.json` (`mathjs`), `apps/server/src/build/licenseFallbacks.ts` (+ the notice generator if Step 5 needs it), manifest, messages, pending list, `check-build.ts`, `apps/server/src/test/pool.test.ts`, `tests/e2e/specs/performance.spec.ts`, README (Known limits), `docs/security-model.md`

**Interfaces:**
- Produces: `evaluateMath(expression: string): string` and `export const MAX_MATH_ELEMENTS = 10_000`.
- Mode `evaluate`: input `{ expression: 1..1,000 characters }`, output `{ result }`, `heavy: true`, `urlFields: ['expression']`, `ui.run: 'live'`. Alias `math-evaluator`.
- Error codes, all on field `expression`, each with one fixed message: `invalid-expression` (anything mathjs throws for the expression, including undefined names and a stack overflow), `function-disabled`, `too-large` (a matrix or range above `MAX_MATH_ELEMENTS` elements, or a result text above 10,000 characters).
- Owner-approved fallback entries, exactly these: `javascript-natural-sort` 0.7.1 (MIT, `Copyright (c) Jim Palmer`) and `seedrandom` 3.0.5 (MIT, `Copyright 2019 David Bau`, the line its README and source state). If the lockfile resolves other versions, stop and ask.

- [ ] **Step 1: Write the failing tests**

```ts
test.each([
  ['2 + 3 * sqrt(16)', '14'], ['1/3', '0.33333333333333'], ['0.1 + 0.2', '0.3'], ['5 cm to inch', '1.9685039370079 inch'],
  ['2^10', '1024'], ['sin(pi/2)', '1'], ['a = 4; a * 2', '[8]'], ['f(x) = x^2; f(4)', '[16]'], ['[1, 2] * 2', '[2, 4]'],
  ['10!', '3628800'], ['sqrt(-4)', '2i'], ['1e500', 'Infinity'],
])('%s = %s', (expression, result) => {
  expect(evaluateMath(expression)).toBe(result);
});
test.each(['2 +', 'foo(1)', 'undefinedName', 'f(x) = f(x); f(1)', '1 +* 2', 'cos.constructor("return 1")()', '"a".constructor'])('%j is an invalid expression', (expression) => {
  expect(() => evaluateMath(expression)).toThrow(expect.objectContaining({ code: 'invalid-expression', field: 'expression' }));
});
test.each(['import({ a: 1 })', 'createUnit("foo")', 'evaluate("1+1")', 'parse("1")', 'simplify("x+x")', 'derivative("x^2", "x")', 'compile("1")', 'parser()', 'chain(1)', 'resolve("x", {})', 'reviver("", 1)'])('%j is disabled', (expression) => {
  expect(() => evaluateMath(expression)).toThrow(expect.objectContaining({ code: 'function-disabled' }));
});
test.each(['1:1e8', '1:0.001:1e3', 'range(0, 1e8)', 'ones(3000, 3000)', 'zeros(1e5, 1e5)', 'identity(1e4)', 'random([200, 200])', 'resize([1], [1e4, 1e4])',
  'diag(ones(1, 200))', 'kron(ones(100, 100), ones(100, 100))', 'ones(100, 100, 100)', 'concat(ones(100, 90), ones(100, 90))'])('%j is too large', (expression) => {
  expect(() => evaluateMath(expression)).toThrow(expect.objectContaining({ code: 'too-large' }));
});
test('messages never quote the expression', () => {
  for (const expression of ['secretName + 1', 'import("secretName")', 'ones(secretName)'])
    expect(() => evaluateMath(expression)).toThrow(expect.objectContaining({ message: expect.not.stringContaining('secretName') }));
});
test('one evaluation does not leak into the next', () => {
  evaluateMath('a = 41');
  expect(() => evaluateMath('a + 1')).toThrow(expect.objectContaining({ code: 'invalid-expression' }));
});
```

A name in the disabled or too-large lists that the installed mathjs does not have at all may be `invalid-expression`; say which under Deviations. Result texts come from `math.format(value, { precision: 14, lowerExp: -7, upperExp: 15 })` (plain digits up to 10^15).

- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.** One mathjs instance (`create(all)`), built on first use. Read mathjs's own security page first and disable everything it names (replace each with a function that throws; `import` last, with `{ override: true }`), plus the names in the test. Evaluate with a fresh scope per call (a `Map`, never a plain object). Bound memory at the source: every function and syntax that makes a matrix or range from numbers (the test's list is the minimum; search mathjs's function list for the others: `range`, `ones`, `zeros`, `identity`, `random`, `randomInt`, `resize`, `diag`, `kron`, `concat`, `reshape`, matrix literals with nested ranges, `map`/`forEach` over a range) checks the element count before allocating, and the result of every evaluation is checked once more. If the range syntax (`1:1e8`) cannot be bounded through the instance's functions, stop and report rather than patching the parser.
- [ ] **Step 4: Measure, then pin.** With a script, find for each of these the peak memory and time of the worst accepted input you can build in 1,000 characters: nested ranges and matrices under the cap, `bignumber` powers and factorials, string concatenation, deep recursion of user functions, many statements. Report the table. Anything above 150 MB (the pool's old generation is 256 MB) needs a bound; anything slow is stopped by the 5 s limit. In `pool.test.ts`: `bignumber(9)^bignumber(9)^bignumber(9)` (or the slowest input you found) ends in the pool's time-limit error and a `format`/`validate` call right after it succeeds; the highest-memory accepted input ends in a result or a clean error and the pool still answers. The matching e2e case in `performance.spec.ts`: the page shows the time-limit message and a second expression then works.
- [ ] **Step 5: Licences.** Add the two fallback entries. mathjs is Apache-2.0 and ships a `NOTICE`: the generated third-party notice must carry it. If the generator (`apps/server/src/build/licenses.ts`) does not include `NOTICE` files, extend it (for every package that ships one), with a test.
- [ ] **Step 6: Bundle.** `LIBRARIES` marker for `mathjs`; the mathjs chunk is loaded only by the worker and only when `math` runs; its gzip size goes in the report. No CSP violation in the console while evaluating (mathjs must not reach `eval` or `new Function`; grep the built chunk for both and explain every hit).
- [ ] **Step 7: Manifest, messages, alias, pending list.** README Known limits: what is disabled, the 10,000-element cap, fourteen significant digits, the time limit (and that the CLI has none). `docs/security-model.md`: a paragraph on the expression language (what is removed, why a fresh scope, the memory cap).
- [ ] **Step 8: Run all checks,** `pnpm openapi:write`, `pnpm e2e`. **Step 9: Commit** `feat(tools): math evaluator`.

---

### Task 9: IBAN and email normaliser

**Files:** `pnpm new-tool iban --category validate`, `pnpm new-tool email-normalize --category validate`; `packages/core/src/iban/iban.ts`, `packages/core/src/email/email.ts` (+ tests), `packages/core/package.json` (`ibantools`, `email-normalizer`), `scripts/license-exceptions.json`, `apps/server/src/build/licenseFallbacks.ts`, manifests, messages, pending list, `check-build.ts`, `inlineBudget.test.ts`, `tests/e2e/specs/secrets.spec.ts`

**Interfaces:**
- Produces:

```ts
export type IbanError = 'no-iban' | 'unknown-country' | 'wrong-length' | 'wrong-format' | 'checksum-not-a-number' | 'wrong-checksum' | 'wrong-national-checksum' | 'qr-iban-not-allowed';
export function checkIban(text: string): {
  valid: boolean; errors: IbanError[];
  iban: string;                 // letters and digits only, upper case; what was read, also when invalid
  formatted: string;            // groups of four
  countryCode: string; bban: string; bankIdentifier: string; branchIdentifier: string; accountNumber: string;   // '' when unknown
};
export function normalizeEmails(text: string): { text: string; total: number; invalid: number };
```

- `iban` mode `validate`: input `{ iban: 1..64 characters }`, no `urlFields`, no `persistFields`. Alias `iban-validator-and-parser`. Spaces and hyphens are dropped, case is ignored. An invalid IBAN is a result; only text with a character other than letters, digits, spaces and hyphens is the error `invalid-characters` (field `iban`).
- `email-normalize` mode `normalize`: input `{ emails ≤ 100,000 characters }` (`ui.fields.emails.widget: 'textarea'`), output as above, no `urlFields`, no `persistFields`. Alias `email-normalizer`. One address per line (`\r\n`, `\n` or `\r`; a final line break starts no line); each line is trimmed; an empty line stays empty and is not counted; a line the library refuses, or one longer than 320 characters, gives an empty line and counts as invalid.
- Owner-approved licence entries, exactly these: an exception in `scripts/license-exceptions.json` for `ibantools` with the licence string it declares (`MIT or MPL-2.0`) and the reason "Dual-licensed; the declaration is not an SPDX expression. tooly takes it under MIT; the package ships LICENSE.MIT."; a fallback for `email-normalizer` 1.0.0 (MIT, `Copyright (c) Corentin Th`). The generated notice must carry ibantools's MIT text, not the MPL one; check it, and stop and report if it does not.

- [ ] **Step 1: Write the failing tests**

```ts
test('IBAN', () => {
  expect(checkIban('de89 3704 0044 0532 0130 00')).toEqual({ valid: true, errors: [], iban: 'DE89370400440532013000', formatted: 'DE89 3704 0044 0532 0130 00',
    countryCode: 'DE', bban: '370400440532013000', bankIdentifier: '37040044', branchIdentifier: '', accountNumber: '0532013000' });
  expect(checkIban('GB29-NWBK-6016-1331-9268-19')).toMatchObject({ valid: true, bankIdentifier: 'NWBK', branchIdentifier: '601613' });
  expect(checkIban('CH9300762011623852957')).toMatchObject({ valid: true, formatted: 'CH93 0076 2011 6238 5295 7', bankIdentifier: '00762' });
  expect(checkIban('DE89370400440532013001')).toMatchObject({ valid: false, errors: ['wrong-checksum'], iban: 'DE89370400440532013001', countryCode: 'DE' });
  expect(checkIban('XX00')).toMatchObject({ valid: false, errors: expect.arrayContaining(['unknown-country']), bban: '' });
  expect(checkIban('DE89')).toMatchObject({ valid: false, errors: expect.arrayContaining(['wrong-length']) });
  expect(checkIban('   ')).toMatchObject({ valid: false, errors: ['no-iban'], iban: '' });
  expect(() => checkIban('DE89<script>')).toThrow(expect.objectContaining({ code: 'invalid-characters', field: 'iban' }));
});
test('emails', () => {
  expect(normalizeEmails('John.Doe+spam@GoogleMail.com\r\n\r\n  A.B+c@Example.org \nnot an email\na@@b\n'))
    .toEqual({ text: 'johndoe@gmail.com\n\na.b+c@example.org\n\n', total: 4, invalid: 2 });
  expect(normalizeEmails('')).toEqual({ text: '', total: 0, invalid: 0 });
  expect(normalizeEmails(`${'a'.repeat(400)}@example.org`)).toMatchObject({ invalid: 1 });
});
```

The first email line's expected output is what `email-normalizer` 1.0.0 returns; the second shows that an unknown domain is only lower-cased.

- [ ] **Step 2: Run; expect FAIL. Step 3: Implement** with `ibantools` (`electronicFormatIBAN`, `validateIBAN`, `extractIBAN`, `friendlyFormatIBAN`; map its eight error numbers to the eight codes by name, and fail the test run if the library has an error number the map does not know) and `email-normalizer` (`normalizeEmail({ email })`; every exception is an invalid line).
- [ ] **Step 4: Measure** `email-normalize` on 100,000 characters in the shapes most likely to be slow in the library's pattern matching (one 320-character line of `a`, of `@`, of `.`, repeated; 14,000 short lines). Above 100 ms, make the mode `heavy`; above 2 s, lower the line cap and report. Add the inline budget rows.
- [ ] **Step 5: Manifests, messages** (a label per IBAN error code, shown as text in the result: German and English), aliases, pending list (two slugs), `LIBRARIES` markers. In `secrets.spec.ts` (or the spec that checks storage): an IBAN and an email typed into these tools reach neither the URL nor browser storage.
- [ ] **Step 6: Run all checks,** `pnpm openapi:write`, `pnpm e2e`. **Step 7: Commit** `feat(tools): IBAN validator`, `feat(tools): email normaliser`.

---

### Task 10: Phone numbers

**Files:** `pnpm new-tool phone --category validate`; `packages/core/src/phone/phone.ts` (+ test), `packages/core/package.json` (`libphonenumber-js`), manifest, messages, pending list, `check-build.ts`, `inlineBudget.test.ts`, README (Known limits)

**Interfaces:**
- Produces:

```ts
export function parsePhone(input: { number: string; defaultCountry: string }): {
  valid: boolean; possible: boolean;
  country: string;              // ISO 3166-1 alpha-2, '' when the number belongs to no single country
  callingCode: string;
  type: string;                 // 'mobile', 'fixed-line', 'fixed-line-or-mobile', 'toll-free', …; '' when unknown
  international: string; national: string; e164: string; rfc3966: string;
};
```

- Mode `parse`: input `{ number: 1..64 characters, defaultCountry: 0 or 2 characters = '' }`, `persistFields: ['defaultCountry']`, no `urlFields`. Alias `phone-parser-and-formatter`.
- Error codes: `invalid-phone` (field `number`: the library finds no number in the text), `invalid-country` (field `defaultCountry`: not a country the library knows; case is ignored).

- [ ] **Step 1: Write the failing test**

```ts
const run = (number: string, defaultCountry = '') => parsePhone({ number, defaultCountry });
test('phone numbers', () => {
  expect(run('+1 (202) 555-0123')).toEqual({ valid: true, possible: true, country: 'US', callingCode: '1', type: 'fixed-line-or-mobile',
    international: '+1 202 555 0123', national: '(202) 555-0123', e164: '+12025550123', rfc3966: 'tel:+12025550123' });
  expect(run('044 668 18 00', 'ch')).toMatchObject({ valid: true, country: 'CH', callingCode: '41', type: 'fixed-line', international: '+41 44 668 18 00', e164: '+41446681800' });
  expect(run('+41 79 123 45 67')).toMatchObject({ type: 'mobile', valid: true });
  expect(run('12', 'CH')).toMatchObject({ valid: false });
  for (const number of ['abc', '044 668 18 00', '+', '   '])
    expect(() => run(number)).toThrow(expect.objectContaining({ code: 'invalid-phone', field: 'number' }));
  for (const country of ['XX', 'C', 'CHE'])
    expect(() => run('044 668 18 00', country)).toThrow(expect.objectContaining({ code: 'invalid-country', field: 'defaultCountry' }));
});
```

- [ ] **Step 2: Run; expect FAIL. Step 3: Implement** with `libphonenumber-js/max` (the metadata that knows number types): `isSupportedCountry`, `parsePhoneNumberFromString`, then the number's own methods; the library's type names are lower-cased with hyphens.
- [ ] **Step 4: Bundle.** Only the `max` metadata is in the build (one `LIBRARIES` marker; a `check-build.ts` check that the `min` and `mobile` metadata are in no chunk, if a marker can tell them apart), loaded by the worker only when `phone` runs. Report the chunk's gzip size; above 150 KiB, stop and report.
- [ ] **Step 5: Manifest, messages, alias, pending list, inline budget row.** README Known limits: the numbering data is as old as the pinned library; the default country is a two-letter code.
- [ ] **Step 6: Run all checks,** `pnpm openapi:write`, `pnpm e2e`. **Step 7: Commit** `feat(tools): phone number parser`.

---

### Task 11: Close-out

**Files:** `tests/e2e/specs/{aliases,network,secrets}.spec.ts`, `apps/server/src/test/contract.test.ts`, `packages/cli/src/run.test.ts`, `README.md`, `docs/security-model.md`, `docs/superpowers/plans/2026-11-13-tooly-milestone-2-roadmap.md`

- [ ] **Step 1: Old URLs.** The alias e2e spec covers all twelve 2D slugs in both locales, each landing on the right tool and mode. `PENDING_LEGACY_SLUGS` holds 22 entries, among them `pdf-signature-checker`, and none of the twelve.
- [ ] **Step 2: Contract tests.** Every new API mode runs through the server contract test and the CLI contract test with exact outputs; no new entry in `EXPECTED_RELAXED` or `RANDOM_OUTPUT`. If one needs relaxing, stop and report. `stopwatch/run` appears in neither, and the CLI refuses it.
- [ ] **Step 3: No network, on every new tool.** Extend the network e2e spec: running each new mode's example (and starting the stopwatch) causes no request to another origin.
- [ ] **Step 4: Sizes.** List the gzip size of each new worker chunk (mathjs, phone metadata, cronstrue, ibantools). The first-load JS of a tool page must not have grown by more than 2 KiB gzip against `main`; if it has, find what leaked into the main thread.
- [ ] **Step 5: Docs.** README: the tools table gains the eleven tools; "Old URLs" gains Time, Numbers and Validate tables; Known limits entries from Tasks 3 to 10 are present; "Third-party" names the four approved licence entries and why. Roadmap: 2D marked done with this plan's file name; the `pdf-signature` row moves to a new line "2F: PDF signature checker (own plan)"; the `cron` row loses `build` and `cron-parser`; the `date-time` row says "no library"; the `iban` row's licence is filled in.
- [ ] **Step 6: Run all checks, `pnpm pins:check`, `pnpm licenses:check`, `pnpm e2e`. Step 7: Commit** `docs: close out Milestone 2D`.
