# tooly Milestone 2C Implementation Plan: Network and Text

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reach parity for the Network and Text categories (nine tools, seventeen old slugs), and close two items parked in 2B: the quadratic duplicate-key check for YAML and the test helper that lives in a production module.

**Architecture:** Each tool is a pure function in `packages/core/src/<area>/`, a `schema.ts` + `tool.ts` manifest in `packages/tools`, and the generic form UI. Only `regex` gets a custom UI (highlighted matches, a reference tab). Data a tool needs (MAC vendor names, FIGlet fonts) is bundled and loaded on use; nothing is fetched at runtime. Randomness arrives through `Deps`.

**Tech Stack:** unchanged, plus `ipaddr.js` (already used by the server, now also in core), `oui-data`, `change-case`, `@sindresorhus/slugify`, `lorem-ipsum`, `figlet`.

**Spec:** `docs/superpowers/specs/2026-11-11-tooly-rewrite-design.md`. Roadmap: `docs/superpowers/plans/2026-11-13-tooly-milestone-2-roadmap.md` (section 2C). How tools are built: `docs/adding-a-tool.md`.

## Global Constraints

- **Clean-room, MIT.** Never open, copy or paraphrase it-tools source, tests or translations. Only its URL slugs may be reused. Reference content (the regex cheat sheet) is written from scratch from the ECMAScript specification; do not copy text from MDN or any other site.
- **Parity only.** Nothing from the spec's "Additions from issues" column (IPv6 subnets, range aggregation, WireGuard, find/replace, sort/dedupe beyond what Task 6 names, data masking) unless a task names it.
- **Dependencies:** licences MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, 0BSD, CC0-1.0, BlueOak-1.0.0 or Unlicense. Exact pins of the newest version pnpm's 1-day release-age gate accepts. Never add `minimumReleaseAgeExclude`. Deny dependency build scripts. Check each library's current docs (context7, or the installed source) before using its API. `pnpm pins:check` and `pnpm licenses:check` must pass. Never add a licence exception or fallback; stop and ask. A library other than the ones a task names needs the owner's approval: stop and ask.
- **No runtime network from browser-side code.** The CSP stays as it is (`default-src 'self'`, no `unsafe-inline`, no `unsafe-eval`, no `wasm-unsafe-eval`). Never weaken the CSP, auth or netguard. A library function that fetches (figlet's font loaders) is never called.
- **Core code is pure:** no DOM, no `Date.now()`, no `Math.random()`, no `crypto.getRandomValues()`; randomness only through the source a function is handed (`{ randomBytes(n): Uint8Array }`).
- **Text is Unicode.** Lengths a user sees are counted in grapheme clusters (`Intl.Segmenter`), never UTF-16 code units; no function may split a surrogate pair or a cluster. Locale-dependent APIs (`Intl.Segmenter`, `Intl.Collator`, `toLocaleLowerCase`) are always called with the fixed locale `'en'`, so the browser, the API and the CLI agree.
- **TDD:** failing test first, watch it fail for the right reason, then implement. Expected values in this plan that are a library's exact output (slugs, case styles, FIGlet art) were written from memory: if a correct implementation disagrees, keep the test's intent, use the real value and list it under Deviations. Never bend the code to a wrong value.
- **Errors:** `ToolError` with a stable kebab-case `code` and the field name; never a bare `Error` for something a user can cause. Messages never contain any part of an input.
- **Bounds:** every string and number in an input schema is bounded. A cost that is not linear in the input gets a bound counted in input units. A writer computes its output length before building and refuses above `MAX_WRITTEN_LENGTH` with `output-too-large` (`assertWithinLimit`).
- **Secrets:** a mode whose input is plausibly a credential is `secret: true` with no `urlFields` or `persistFields` (Task 5, `obfuscate`).
- **i18n:** every new message exists in `en.json` and `de.json` with a real German translation; no `[TODO de]` left. Tool descriptions never say where a tool runs (`manifests.test.ts` forbids it).
- **Per task, before commit:** `pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build`; `pnpm openapi:write` when a manifest changed; `pnpm e2e` when a tool or UI changed. A new library gets a `LIBRARIES` marker in `apps/web/scripts/check-build.ts` (grep the built worker chunk for it first). A taken-over slug leaves `PENDING_LEGACY_SLUGS` and the pinned pending count in `legacySlugs.test.ts` drops with it (51 at the start of this plan, 34 at the end).
- **Shared files:** never run a file-wide search-and-replace on `apps/web/messages/*.json`, `README.md` or a snapshot; edit only your own tool's lines and read the removed lines of your diff before committing. `rm`, `mv` and `cp` are interactive in this shell: use `command rm` etc.
- **Formatting:** Prettier, 120 characters. Comments explain why.
- **Commits:** conventional-commit style, at least one per task, on branch `milestone-2c`. No AI attribution lines (the commit hook rejects them). Never commit `.superpowers/`, `dist/` or Playwright output. Never push.

## Calls made while planning (please check)

| Call | Why | Cost if wrong |
|---|---|---|
| `oui-data` (BSD-2-Clause), cut to prefix and organisation name by a script; the result is committed and loaded on use (owner's choice) | The full table with addresses is 5.7 MB | The committed file (about 1.3 MB) changes whenever the table is refreshed |
| 20 FIGlet fonts, listed in Task 8 (owner's choice: a curated set) | figlet ships about 300 (18.9 MB) | Edit the list; each font is one line |
| ASCII art accepts printable ASCII and line breaks only | FIGlet fonts have no other glyphs and figlet drops what it cannot draw without saying so | Umlauts are refused although some fonts could draw them |
| IPv4 only in `subnet`, `range` and `convert`; octets must be plain decimal | Parity; IPv6 subnets are Milestone 3. `010.0.0.1` means 8.0.0.1 to some programs and 10.0.0.1 to others | Octal and hex spellings are refused |
| ULA prefixes come from 40 random bits (RFC 4193 allows any pseudo-random source), with no MAC address input | No reason to ask for a MAC address | Not reproducible from a MAC address |
| A generated MAC address without a prefix is locally administered and unicast | It cannot collide with a real vendor's device | Users who want a "real-looking" address must give a prefix |
| `case` returns all twelve styles at once and converts each line on its own | One paste, every style; a list of names stays a list | API callers get eleven styles they did not ask for |
| `@sindresorhus/slugify` with its defaults (`ü` becomes `ue`, `&` becomes `and`) | Maintained, transliterates; the roadmap named no library | Different slugs than the old site for some inputs |
| `lorem-ipsum` package with our random source | Maintained; the roadmap named no library | Swap it behind `generateLorem` |
| `obfuscate` is a secret mode | People paste API keys and tokens into it | Its settings are not remembered or shareable |
| `regex` gets a custom UI; error messages for a bad pattern are one fixed text | Matches need highlighting; engines word their errors differently and quote the pattern | Users do not see the engine's reason |
| Regex tester: JavaScript flavour only, at most 1,000 matches, 100,000 characters; a runaway pattern is stopped by the 5 s limit | A backtracking engine cannot be bounded in input units | A slow but legitimate pattern is cut off |
| The cheat sheet is a mode that returns data; German texts are UI messages keyed by entry id | Same content for UI, API and CLI; the pattern for `git-memo` and `http-status` in 2E | API and CLI output is English only |
| YAML duplicate keys are found by our own linear pass instead of the library's `uniqueKeys` | The library compares every key with every other: 50,000 keys take 14 s | Glue of about 30 lines to keep equal to the library's rule (a property test does) |

## Review Focus

Inputs the spec implies and that no existing test covers. Each has a test in the task named.

1. **IPv4 addresses in spellings that libraries read differently** (`010.0.0.1`, `192.168.1`, `0x7f.0.0.1`, `1.2.3.4/255.0.255.0`). Expected: `invalid-ip` or `invalid-mask`, never a silently different address. → Task 2.
2. **Text with emoji sequences and combining accents** in statistics, numeronyms and obfuscation. Expected: one family emoji is one character; no output contains half a surrogate pair. → Tasks 5 and 7.
3. **A catastrophic pattern** (`(a+)+$` against `'a'.repeat(40) + '!'`) and patterns that match the empty string (`a*`). Expected: a clean time-limit error with the server still answering, and a terminating match list. → Task 9.
4. **MAC addresses as people paste them** (`aa-bb-cc-dd-ee-ff`, `aabb.ccdd.eeff`, `AABBCCDDEEFF`, only the first three octets, a locally administered address). Expected: the same vendor for every notation; "locally administered" said plainly instead of "unknown". → Task 4.
5. **Lists with Windows line endings, a trailing newline, or a million lines with a long prefix.** Expected: no `\r` in any item, no empty last item, and `output-too-large` before any text is built. → Task 6.

## File Structure

```
packages/core/src/
  testSupport.ts            seededSource (tests only, not exported from index.ts)
  random.ts                 randomBelow, randomFloat
  ip/ip.ts                  subnetInfo, rangeToCidr, convertIpv4, generateUla
  port/port.ts              randomPort
  mac/{mac.ts,vendors.ts,oui.generated.ts}   generateMacs, lookupVendor; the cut-down table
  text/{case.ts,slug.ts,numeronym.ts,obfuscate.ts,segment.ts}
  lines/lines.ts            convertLines
  textstats/textstats.ts    countText
  lorem/lorem.ts            generateLorem
  asciiart/{asciiart.ts,fonts.ts}   drawAscii; one loader per font
  regex/{regex.ts,cheatSheet.ts}    testRegex, REGEX_CHEAT_SHEET
  format/yaml.ts            Task 10: linear duplicate-key pass
packages/core/scripts/generate-oui.ts
packages/tools/src/testing.ts        createFixedDeps (moved out of deps.ts)
packages/tools/src/tools/{ip,random-port,mac,text-transform,lines,text-stats,lorem,ascii-art,regex}/{schema.ts,tool.ts,tool.test.ts}
apps/web/src/tools/regex/{UI.svelte,TestView.svelte,SheetView.svelte,UI.test.ts}
tests/e2e/{drivers.ts,specs/}
```

Every tool is created with `pnpm new-tool <slug> --category network|text` (plus `--ui custom` for `regex`); the generated core folder is renamed to the path above and the export in `packages/core/src/index.ts` updated, as `docs/adding-a-tool.md` describes.

---

### Task 1: Test helpers out of production code; shared random helpers

`createFixedDeps` (a seeded, insecure generator) is exported from `packages/tools/src/deps.ts`, a module the server and the browser worker load. Core tests each carry their own copy of the same generator.

**Files:**
- Create: `packages/tools/src/testing.ts`, `packages/core/src/testSupport.ts`, `packages/core/src/random.ts` (+ `random.test.ts`)
- Modify: `packages/tools/src/deps.ts`, `packages/tools/src/index.ts`, `packages/tools/package.json` (subpath export `./testing`), every importer of `createFixedDeps`, `docs/adding-a-tool.md` (the import in its examples)

**Interfaces:**
- Produces:

```ts
// packages/tools/src/testing.ts (import as '@tooly/tools/testing'); same behaviour as today
export function createFixedDeps(options?: { now?: Date; seed?: number; dns?: DnsResolver }): Deps;
// packages/core/src/testSupport.ts
export function seededSource(seed?: number, now?: string): { now(): Date; randomBytes(length: number): Uint8Array };
// packages/core/src/random.ts
export interface RandomSource { randomBytes(length: number): Uint8Array }
/** Uniform integer in [0, n); n is an integer from 1 to 2^32. Rejection sampling, no modulo bias. */
export function randomBelow(n: number, source: RandomSource): number;
/** Uniform float in [0, 1) from 32 random bits. */
export function randomFloat(source: RandomSource): number;
```

- [ ] **Step 1: Write failing tests.** `browser-safe.test.ts` (or `check-build.ts`, whichever already checks what the worker ships): the text `mulberry32` is in no built chunk and `@tooly/tools` (the index) does not export `createFixedDeps`. `random.test.ts`: with a source that cycles bytes 0..255, 6,000 draws of `randomBelow(6, …)` hit every value equally often (values from rejected draws do not count); `randomBelow(1, …)` is 0 without reading bytes; `randomBelow(0, …)`, `randomBelow(1.5, …)` and `randomBelow(2 ** 32 + 1, …)` throw a `RangeError` (a programming error, not user input); `randomFloat` is `0` for four zero bytes and below 1 for four `0xff` bytes.
- [ ] **Step 2: Run; expect FAIL. Step 3: Implement.** Move the function, update importers. Existing core tests keep their own copies; new ones in this plan use `seededSource`.
- [ ] **Step 4: Run all checks. Step 5: Commit** `refactor(tools): keep the seeded test source out of production modules`.

---

### Task 2: IP addresses

**Files:** `pnpm new-tool ip --category network`; `packages/core/src/ip/ip.ts` (+ test), `packages/core/package.json` (`ipaddr.js`, the server's exact version), manifest, messages, pending list, `check-build.ts`

**Interfaces:**
- Consumes: `RandomSource` (Task 1).
- Produces:

```ts
export interface SubnetInfo {
  network: string; prefix: number; mask: string; wildcard: string;
  broadcast: string;            // '' for /31 and /32, which have none
  firstHost: string; lastHost: string;
  hosts: number; addresses: number;
  addressClass: 'A' | 'B' | 'C' | 'D' | 'E'; private: boolean;
}
export function subnetInfo(cidr: string): SubnetInfo;
export function rangeToCidr(input: { start: string; end: string }):
  { cidr: string; first: string; last: string; addresses: number; requested: number };
export function convertIpv4(address: string):
  { decimal: number; hex: string; binary: string; ipv6Mapped: string; ipv6Full: string };
export function generateUla(input: { subnet: number }, source: RandomSource):
  { prefix: string; subnet: string };
```

- Modes, all `runsOn: 'browser'`, strings ≤ 50:
  - `subnet`: input `{ cidr }` (`address/prefix` or `address/mask`), `urlFields: ['cidr']`. Alias `ipv4-subnet-calculator`.
  - `range`: input `{ start, end }`, `urlFields` both. Alias `ipv4-range-expander`.
  - `convert`: input `{ address }`, `urlFields: ['address']`. Alias `ipv4-address-converter`.
  - `ula`: input `{ subnet: integer 0..65535 = 1 }`, `ui.run: 'submit'`. Alias `ipv6-ula-generator`.
- Error codes: `invalid-ip`, `invalid-cidr` (no or bad prefix part), `invalid-mask`, `ipv6-not-supported`, `invalid-range` (end before start, on field `end`).

- [ ] **Step 1: Write the failing test**

```ts
test('subnet', () => {
  expect(subnetInfo('192.168.1.10/24')).toEqual({
    network: '192.168.1.0', prefix: 24, mask: '255.255.255.0', wildcard: '0.0.0.255', broadcast: '192.168.1.255',
    firstHost: '192.168.1.1', lastHost: '192.168.1.254', hosts: 254, addresses: 256, addressClass: 'C', private: true,
  });
  expect(subnetInfo(' 10.1.2.3/255.255.240.0 ')).toMatchObject({
    network: '10.1.0.0', prefix: 20, broadcast: '10.1.15.255', firstHost: '10.1.0.1', lastHost: '10.1.15.254',
    hosts: 4094, addresses: 4096, addressClass: 'A',
  });
  expect(subnetInfo('203.0.113.5/31')).toMatchObject({
    network: '203.0.113.4', broadcast: '', firstHost: '203.0.113.4', lastHost: '203.0.113.5', hosts: 2, private: false,
  });
  expect(subnetInfo('203.0.113.5/32')).toMatchObject({ broadcast: '', firstHost: '203.0.113.5', lastHost: '203.0.113.5', hosts: 1 });
  expect(subnetInfo('0.0.0.0/0')).toMatchObject({ addresses: 4_294_967_296, hosts: 4_294_967_294, mask: '0.0.0.0' });
});
test.each([
  ['010.0.0.1/8', 'invalid-ip'], ['192.168.1/24', 'invalid-ip'], ['0x7f.0.0.1/8', 'invalid-ip'], ['256.1.1.1/8', 'invalid-ip'],
  ['1.2.3.4', 'invalid-cidr'], ['1.2.3.4/33', 'invalid-cidr'], ['1.2.3.4/-1', 'invalid-cidr'], ['1.2.3.4/08', 'invalid-cidr'],
  ['1.2.3.4/255.0.255.0', 'invalid-mask'], ['::1/64', 'ipv6-not-supported'], ['', 'invalid-cidr'],
])('%j is refused with %s', (cidr, code) => {
  expect(() => subnetInfo(cidr)).toThrow(expect.objectContaining({ code, field: 'cidr' }));
});
test('range', () => {
  expect(rangeToCidr({ start: '192.168.1.100', end: '192.168.1.255' }))
    .toEqual({ cidr: '192.168.1.0/24', first: '192.168.1.0', last: '192.168.1.255', addresses: 256, requested: 156 });
  expect(rangeToCidr({ start: '10.0.0.1', end: '10.0.1.0' })).toMatchObject({ cidr: '10.0.0.0/23', addresses: 512, requested: 256 });
  expect(rangeToCidr({ start: '8.8.8.8', end: '8.8.8.8' })).toMatchObject({ cidr: '8.8.8.8/32', requested: 1 });
  expect(rangeToCidr({ start: '0.0.0.0', end: '255.255.255.255' })).toMatchObject({ cidr: '0.0.0.0/0' });
  expect(() => rangeToCidr({ start: '10.0.0.2', end: '10.0.0.1' })).toThrow(expect.objectContaining({ code: 'invalid-range', field: 'end' }));
  expect(() => rangeToCidr({ start: '010.0.0.1', end: '10.0.0.9' })).toThrow(expect.objectContaining({ code: 'invalid-ip', field: 'start' }));
});
test('convert', () => {
  expect(convertIpv4('192.168.1.1')).toEqual({
    decimal: 3_232_235_777, hex: 'C0A80101', binary: '11000000101010000000000100000001',
    ipv6Mapped: '::ffff:c0a8:101', ipv6Full: '0000:0000:0000:0000:0000:ffff:c0a8:0101',
  });
  expect(convertIpv4('0.0.0.0')).toMatchObject({ decimal: 0, hex: '00000000', ipv6Mapped: '::ffff:0:0' });
  expect(convertIpv4('255.255.255.255').decimal).toBe(4_294_967_295);
});
test('ULA', () => {
  const fixed = (bytes: number[]) => ({ randomBytes: (n: number) => Uint8Array.from(bytes.slice(0, n)) });
  expect(generateUla({ subnet: 1 }, fixed([0x12, 0x34, 0x56, 0x78, 0x9a])))
    .toEqual({ prefix: 'fd12:3456:789a::/48', subnet: 'fd12:3456:789a:1::/64' });
  expect(generateUla({ subnet: 0xff }, fixed([0, 0, 0, 0, 1]))).toEqual({ prefix: 'fd00:0:1::/48', subnet: 'fd00:0:1:ff::/64' });
});
```

Property: for any IPv4 address and prefix 0..30, `firstHost` and `lastHost` lie inside the network, `hosts === addresses - 2`, and `subnetInfo(network + '/' + prefix)` returns the same network.

- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement** with `ipaddr.js` for parsing and IPv6 formatting. Accept an IPv4 address only when `ipaddr.IPv4.isValidFourPartDecimal` does and no octet has a leading zero; arithmetic on unsigned 32-bit values (`>>> 0`), never on strings.
- [ ] **Step 4: Manifest, messages (every field and output field, the five class labels are plain letters), aliases, pending list (four slugs).** `LIBRARIES` marker for `ipaddr.js`.
- [ ] **Step 5: Run all checks,** `pnpm openapi:write`, `pnpm e2e`. **Step 6: Commit** `feat(tools): IP subnet, range, converter and ULA`.

---

### Task 3: Random port

**Files:** `pnpm new-tool random-port --category network`; `packages/core/src/port/port.ts` (+ test), manifest, messages, pending list

**Interfaces:**
- Consumes: `randomBelow` (Task 1).
- Produces: `randomPort(input: { min: number; max: number }, source: RandomSource): number`.
- Mode `generate`: input `{ min: integer 1..65535 = 1024, max: integer 1..65535 = 65535 }`, output `{ port }`, `ui.run: 'submit'`, `persistFields` both. Alias `random-port-generator`.

- [ ] **Step 1: Write the failing test:** with `seededSource()`, 2,000 draws for `{ min: 8000, max: 8003 }` return only 8000..8003 and each at least once; `{ min: 443, max: 443 }` is 443; the same seed gives the same port; `{ min: 9000, max: 8000 }` throws `invalid-range` on field `max`.
- [ ] **Step 2: Run; expect FAIL. Step 3: Implement. Step 4: Manifest, messages, alias, pending list.**
- [ ] **Step 5: Run all checks,** `pnpm openapi:write`, `pnpm e2e`. **Step 6: Commit** `feat(tools): random port`.

---

### Task 4: MAC addresses

**Files:** `pnpm new-tool mac --category network`; `packages/core/src/mac/{mac.ts,vendors.ts}` (+ tests), `packages/core/scripts/generate-oui.ts`, `packages/core/src/mac/oui.generated.ts`, `packages/core/package.json` (`oui-data`, script `oui:write`), manifest, messages, pending list, README (Known limits, Third-party data)

**Interfaces:**
- Produces:

```ts
export type MacSeparator = 'colon' | 'hyphen' | 'dot' | 'none';   // dot is the three-group form aabb.ccdd.eeff
export function generateMacs(
  input: { count: number; prefix: string; separator: MacSeparator; uppercase: boolean }, source: RandomSource): string[];
/** `table` maps upper-case hex prefixes (6, 7 or 9 digits) to organisation names. */
export function lookupVendor(address: string, table: ReadonlyMap<string, string>):
  { prefix: string; vendor: string; found: boolean; locallyAdministered: boolean; multicast: boolean };
export function loadVendors(): Promise<ReadonlyMap<string, string>>;   // vendors.ts; dynamic import of the generated table
```

- Modes:
  - `generate`: input `{ count: integer 1..100 = 1, prefix ≤ 17 = '', separator = 'colon', uppercase = true }`, output `{ addresses: string[] }`, `ui.run: 'submit'`, `persistFields`: `separator`, `uppercase`. Alias `mac-address-generator`.
  - `lookup`: input `{ address ≤ 32 }`, output as `lookupVendor`, `urlFields: ['address']`. Alias `mac-address-lookup`.
- Error codes: `invalid-mac` (not hex pairs, or more than six octets; `lookup` needs at least three), `invalid-prefix` (`generate`: more than five octets or not hex).

- [ ] **Step 1: Write the failing tests**

```ts
const bytes = (list: number[]) => { let i = 0; return { randomBytes: (n: number) => Uint8Array.from({ length: n }, () => list[i++ % list.length] ?? 0) }; };
const base = { count: 1, prefix: '', separator: 'colon', uppercase: true } as const;
test('generate', () => {
  // Without a prefix the first octet is made locally administered (bit 1 set) and unicast (bit 0 clear).
  expect(generateMacs(base, bytes([0xff, 1, 2, 3, 4, 5]))).toEqual(['FE:01:02:03:04:05']);
  expect(generateMacs({ ...base, prefix: '00-1a-2b' }, bytes([0xff, 1, 2]))).toEqual(['00:1A:2B:FF:01:02']);
  expect(generateMacs({ ...base, separator: 'dot', uppercase: false }, bytes([0xff, 1, 2, 3, 4, 5]))).toEqual(['fe01.0203.0405']);
  expect(generateMacs({ ...base, separator: 'none' }, bytes([0, 1, 2, 3, 4, 5]))).toEqual(['020102030405']);
  expect(generateMacs({ ...base, count: 100 }, seededSource())).toHaveLength(100);
  for (const prefix of ['zz', '0', '00:11:22:33:44:55', '00:11:22:33:44:5'])
    expect(() => generateMacs({ ...base, prefix }, seededSource())).toThrow(expect.objectContaining({ code: 'invalid-prefix', field: 'prefix' }));
});
const table = new Map([['00000C', 'Cisco Systems, Inc'], ['0055DA0', 'Short Prefix Ltd'], ['70B3D5001', 'Tiny Block GmbH']]);
test.each(['00:00:0c:12:34:56', '00-00-0C-12-34-56', '0000.0c12.3456', '00000C123456', ' 00:00:0c ', '00000c'])('%j is Cisco', (address) => {
  expect(lookupVendor(address, table)).toEqual({ prefix: '00:00:0C', vendor: 'Cisco Systems, Inc', found: true, locallyAdministered: false, multicast: false });
});
test('longest registered prefix wins; unknown and special addresses', () => {
  expect(lookupVendor('70:B3:D5:00:1F:FF', table)).toMatchObject({ vendor: 'Tiny Block GmbH', found: true });
  expect(lookupVendor('00:55:DA:0F:00:00', table)).toMatchObject({ vendor: 'Short Prefix Ltd', found: true });
  expect(lookupVendor('00:55:DA', table)).toMatchObject({ found: false });   // three octets cannot select a 28-bit block
  expect(lookupVendor('AC:DE:48:00:00:00', table)).toMatchObject({ found: false, vendor: '', locallyAdministered: false });
  expect(lookupVendor('02:00:00:00:00:00', table)).toMatchObject({ found: false, locallyAdministered: true });
  expect(lookupVendor('01:00:5E:00:00:01', table)).toMatchObject({ multicast: true });
  for (const address of ['', '00:00', 'zz:zz:zz', '00:00:0c:12:34:56:78', '0:0:c'])
    expect(() => lookupVendor(address, table)).toThrow(expect.objectContaining({ code: 'invalid-mac', field: 'address' }));
});
test('the bundled table', async () => {
  const vendors = await loadVendors();
  expect(vendors.size).toBeGreaterThan(30_000);
  expect(lookupVendor('00:00:0C:00:00:00', vendors).vendor).toMatch(/^Cisco/);
  for (const [prefix, name] of vendors) { expect(prefix).toMatch(/^[0-9A-F]{6,9}$/); expect(name.length).toBeGreaterThan(0); expect(name.length).toBeLessThanOrEqual(120); }
});
test('the committed table matches the installed oui-data', () => { /* run the generator in memory, compare with the file */ });
```

- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Write `generate-oui.ts`** (`pnpm --filter @tooly/core oui:write`). It reads the installed `oui-data`, keeps for each prefix the first line of its entry (the organisation name), trims it, cuts it to 120 characters, drops entries without a name, sorts by prefix and writes `oui.generated.ts` exporting one string (`PREFIX<TAB>NAME` per line) plus the package version it came from. Look at what the installed package really holds (key lengths, entry layout) before writing; if it has only 24-bit prefixes, the longer-prefix tests still run on the injected table. `oui-data` goes into core's `dependencies`, not `devDependencies`, so that the licence gate and the generated third-party notice cover data we redistribute; check that the notice names it, and stop and report if it does not.
- [ ] **Step 4: Implement** `mac.ts` and `vendors.ts` (`loadVendors` imports the generated module dynamically, parses it once and caches the map).
- [ ] **Step 5: Check the size.** After `pnpm build`, find the table's chunk: it must be loaded only when `lookup` runs (not with `generate`, not on the page's main thread; add a `check-build.ts` marker for it: a vendor name from the table), and its gzip size goes in the report. Above 700 KiB gzip, stop and report.
- [ ] **Step 6: Manifest, messages, aliases, pending list (two slugs).** README: Known limits (the table's date and source; private and randomised addresses have no vendor); a line under third-party data naming `oui-data` and the IEEE registry.
- [ ] **Step 7: Run all checks,** `pnpm openapi:write`, `pnpm e2e`. **Step 8: Commit** `feat(tools): MAC address generator and vendor lookup`.

---

### Task 5: Text transform

**Files:** `pnpm new-tool text-transform --category text`; `packages/core/src/text/{segment.ts,case.ts,slug.ts,numeronym.ts,obfuscate.ts}` (+ tests), manifest, messages, pending list, `check-build.ts`

**Interfaces:**
- Produces:

```ts
// segment.ts
export function graphemes(text: string): string[];          // Intl.Segmenter('en', { granularity: 'grapheme' })
// case.ts
export type CaseStyle = 'lower' | 'upper' | 'camel' | 'pascal' | 'capital' | 'sentence' | 'constant' | 'snake' | 'kebab' | 'dot' | 'path' | 'train';
export function convertCase(text: string): Record<CaseStyle, string>;
// slug.ts
export function slugify(input: { text: string; separator: 'hyphen' | 'underscore'; lowercase: boolean }): string;
// numeronym.ts
export function numeronym(text: string): string;
// obfuscate.ts
export function obfuscate(input: { text: string; keepFirst: number; keepLast: number; keepSpaces: boolean }): string;
```

- Modes (text ≤ 100,000 for `case`, ≤ 10,000 for the others):
  - `case`: output one string field per style. Alias `case-converter`.
  - `slug`: input `{ text, separator = 'hyphen', lowercase = true }`, output `{ text }`, `persistFields`: `separator`, `lowercase`. Alias `slugify-string`.
  - `numeronym`: output `{ text }`. Alias `numeronym-generator`.
  - `obfuscate`: input `{ text, keepFirst: integer 0..100 = 4, keepLast: integer 0..100 = 4, keepSpaces = true }`, output `{ text }`, `secret: true`, `ui.run: 'live'`. Alias `string-obfuscator`.

- [ ] **Step 1: Write the failing tests**

```ts
test('case styles', () => {
  expect(convertCase('fooBar baz-qux')).toEqual({
    lower: 'foobar baz-qux', upper: 'FOOBAR BAZ-QUX', camel: 'fooBarBazQux', pascal: 'FooBarBazQux',
    capital: 'Foo Bar Baz Qux', sentence: 'Foo bar baz qux', constant: 'FOO_BAR_BAZ_QUX', snake: 'foo_bar_baz_qux',
    kebab: 'foo-bar-baz-qux', dot: 'foo.bar.baz.qux', path: 'foo/bar/baz/qux', train: 'Foo-Bar-Baz-Qux',
  });
});
test('each line is converted on its own; line endings survive', () => {
  expect(convertCase('first name\r\nlast name\n').snake).toBe('first_name\r\nlast_name\n');
  expect(convertCase('').camel).toBe('');
});
test('slug', () => {
  expect(slugify({ text: 'Déjà Vu & Füße!', separator: 'hyphen', lowercase: true })).toBe('deja-vu-and-fuesse');
  expect(slugify({ text: 'Hello World', separator: 'underscore', lowercase: false })).toBe('Hello_World');
  expect(slugify({ text: '  ', separator: 'hyphen', lowercase: true })).toBe('');
});
test('numeronym', () => {
  expect(numeronym('internationalization')).toBe('i18n');
  expect(numeronym('Kubernetes, localization and more!')).toBe('K8s, l10n and m2e!');     // words of up to 3 characters stay
  expect(numeronym('the cat')).toBe('the cat');
  expect(numeronym('Müllabfuhr')).toBe('M8r');
  expect(numeronym('résumés')).toBe('r5s');                                    // combining accents count with their letter
  expect(numeronym('line one\n\tline two')).toBe('l2e one\n\tl2e two');
});
test('obfuscate', () => {
  const base = { keepFirst: 4, keepLast: 4, keepSpaces: true };
  expect(obfuscate({ ...base, text: 'Lorem ipsum dolor' })).toBe('Lore* ***** *olor');
  expect(obfuscate({ ...base, text: 'Lorem ipsum dolor', keepSpaces: false })).toBe('Lore*********olor');
  expect(obfuscate({ ...base, text: 'short' })).toBe('short');                              // nothing left to hide
  expect(obfuscate({ ...base, text: 'sk-👨‍👩‍👧-secret-key', keepFirst: 3, keepLast: 0 })).toBe('sk-************');
  expect(obfuscate({ ...base, text: 'abcdef', keepFirst: 0, keepLast: 0 })).toBe('******');
});
```

Property (fast-check, full Unicode strings): `obfuscate` and `numeronym` never return a string with a lone surrogate when the input has none, and `obfuscate` returns as many grapheme clusters as it was given.

- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.** `case.ts`: `change-case` for ten styles, `toLowerCase`/`toUpperCase` for two; split on `/(\r?\n)/` and convert the odd parts only. `slug.ts`: `@sindresorhus/slugify` with its defaults plus `separator` and `lowercase`. `numeronym.ts`: a word is a maximal run of `[\p{L}\p{M}\p{N}]`; a word of four or more grapheme clusters becomes first cluster, the count of the ones between, last cluster; everything else is copied. `obfuscate.ts`: per grapheme cluster, `*` for each hidden one; a cluster that is white space stays when `keepSpaces`.
- [ ] **Step 4: Manifest, messages, aliases, pending list (four slugs).** `LIBRARIES` markers for `change-case` and `@sindresorhus/slugify` (or its transliteration table).
- [ ] **Step 5: Run all checks,** `pnpm openapi:write`, `pnpm e2e`. In `secrets.spec.ts`: text typed into `obfuscate` reaches neither the URL nor browser storage.
- [ ] **Step 6: Commit** `feat(tools): text transform (case, slug, numeronym, obfuscate)`.

---

### Task 6: Lines

**Files:** `pnpm new-tool lines --category text`; `packages/core/src/lines/lines.ts` (+ test), manifest, messages, pending list

**Interfaces:**
- Produces:

```ts
export interface LinesOptions {
  trim: boolean; removeEmpty: boolean; lowercase: boolean; dedupe: boolean;
  sort: 'none' | 'asc' | 'desc'; reverse: boolean;
  itemPrefix: string; itemSuffix: string; separator: string; listPrefix: string; listSuffix: string;
}
export function convertLines(input: { text: string } & LinesOptions): string;
```

- Mode `convert`: input `{ text ≤ 1_000_000, trim = true, removeEmpty = true, lowercase = false, dedupe = false, sort = 'none', reverse = false, itemPrefix ≤ 50 = '', itemSuffix ≤ 50 = '', separator ≤ 50 = ', ', listPrefix ≤ 50 = '', listSuffix ≤ 50 = '' }`; `ui.fields.separator.widget: 'textarea'` (a separator may be a line break); output `{ text }`; `persistFields`: every option; `heavy: true`. Alias `list-converter`.
- Order of operations, fixed: split on `\r\n`, `\n` or `\r`; a final empty piece after a trailing line break is not an item; trim; remove empty; lowercase; dedupe (first occurrence stays); sort (`Intl.Collator('en', { numeric: true })`); reverse; wrap each item; join; wrap the list.

- [ ] **Step 1: Write the failing test**

```ts
const off: LinesOptions = { trim: false, removeEmpty: false, lowercase: false, dedupe: false, sort: 'none', reverse: false,
  itemPrefix: '', itemSuffix: '', separator: ', ', listPrefix: '', listSuffix: '' };
test('a pasted column becomes a quoted list', () => {
  expect(convertLines({ ...off, text: 'b\n a \n\nb\nc', trim: true, removeEmpty: true, dedupe: true, sort: 'asc',
    itemPrefix: '"', itemSuffix: '"', listPrefix: '[', listSuffix: ']' })).toBe('["a", "b", "c"]');
});
test('line endings and the trailing newline', () => {
  expect(convertLines({ ...off, text: 'a\r\nb\rc\n' })).toBe('a, b, c');
  expect(convertLines({ ...off, text: 'a\n\n' })).toBe('a, ');           // one real empty line, kept when removeEmpty is off
  expect(convertLines({ ...off, text: '' })).toBe('');
});
test('order of the steps', () => {
  expect(convertLines({ ...off, text: 'B\nb\nA', lowercase: true, dedupe: true })).toBe('b, a');
  expect(convertLines({ ...off, text: 'item10\nitem2\nItem1', sort: 'asc' })).toBe('Item1, item2, item10');
  expect(convertLines({ ...off, text: 'a\nb\nc', sort: 'desc', reverse: true })).toBe('a, b, c');
  expect(convertLines({ ...off, text: 'a\nb', separator: '\n', itemPrefix: '- ' })).toBe('- a\n- b');
});
test('the output size is checked before anything is built', () => {
  const text = 'x\n'.repeat(500_000);
  expect(() => convertLines({ ...off, text, itemPrefix: 'p'.repeat(50) })).toThrow(expect.objectContaining({ code: 'output-too-large' }));
});
```

- [ ] **Step 2: Run; expect FAIL. Step 3: Implement** (sum the lengths, call `assertWithinLimit`, then join).
- [ ] **Step 4: Measure** the worst accepted input (1,000,000 characters of one-character lines, dedupe and sort on) in the server pool; above 2 s, say so in the report with the numbers.
- [ ] **Step 5: Manifest, messages, alias, pending list. Step 6: Run all checks,** `pnpm openapi:write`, `pnpm e2e`. **Step 7: Commit** `feat(tools): list converter`.

---

### Task 7: Text statistics

**Files:** `pnpm new-tool text-stats --category text`; `packages/core/src/textstats/textstats.ts` (+ test), manifest, messages, pending list

**Interfaces:**
- Produces: `countText(text: string): { characters: number; charactersNoSpaces: number; words: number; lines: number; codePoints: number; bytes: number }`.
- Mode `count`: input `{ text ≤ 1_000_000 }`, `heavy: true`. Alias `text-statistics`.
- Definitions: `characters` are grapheme clusters; `charactersNoSpaces` leaves out clusters that are white space; `words` are the word-like segments of `Intl.Segmenter('en', { granularity: 'word' })`; `lines` is 0 for empty text, else the number of line breaks plus one, a final line break not starting a line; `bytes` is the UTF-8 length, a lone surrogate counting 3 (what an encoder writes for it).

- [ ] **Step 1: Write the failing test**

```ts
test('counts', () => {
  expect(countText('')).toEqual({ characters: 0, charactersNoSpaces: 0, words: 0, lines: 0, codePoints: 0, bytes: 0 });
  expect(countText('Hello, wörld! 👨‍👩‍👧')).toEqual({ characters: 15, charactersNoSpaces: 13, words: 2, lines: 1, codePoints: 19, bytes: 33 });
  expect(countText('a\nb\r\nc\n')).toMatchObject({ lines: 3, words: 3 });
  expect(countText('\n')).toMatchObject({ lines: 1, characters: 1, words: 0 });
  expect(countText("don't stop")).toMatchObject({ words: 2 });
  expect(countText('\ud83d')).toMatchObject({ bytes: 3, codePoints: 1 });
});
```

Property: for any string without lone surrogates, `bytes` equals `new TextEncoder().encode(text).length` and `codePoints` equals `[...text].length`.

- [ ] **Step 2: Run; expect FAIL. Step 3: Implement** (the segmenter set up as in Task 5's `segment.ts`; iterate the segmenter rather than building an array for a million characters).
- [ ] **Step 4: Measure** 1,000,000 characters in Node and in the browser worker; if either is above 2.5 s, lower the input limit to the largest power of ten times 1, 2 or 5 that stays under it, and say so.
- [ ] **Step 5: Manifest, messages, alias, pending list. Step 6: Run all checks,** `pnpm openapi:write`, `pnpm e2e`. **Step 7: Commit** `feat(tools): text statistics`.

---

### Task 8: Lorem ipsum and ASCII art

Two generators whose content comes from a library.

**Files:** `pnpm new-tool lorem --category text`, `pnpm new-tool ascii-art --category text`; `packages/core/src/lorem/lorem.ts`, `packages/core/src/asciiart/{asciiart.ts,fonts.ts}` (+ tests), manifests, messages, pending list, `check-build.ts`, README (Known limits)

**Interfaces:**
- Consumes: `randomFloat`, `RandomSource` (Task 1).
- Produces:

```ts
export function generateLorem(
  input: { paragraphs: number; sentences: number; words: number; startWithLorem: boolean; asHtml: boolean }, source: RandomSource): string;
export const ASCII_FONTS = ['standard', 'slant', 'big', 'small', 'banner', 'block', 'bubble', 'digital', 'doom', 'ghost',
  'graffiti', 'isometric1', 'lean', 'mini', 'script', 'shadow', 'speed', 'star-wars', 'larry-3d', 'ansi-shadow'] as const;
export type AsciiFont = (typeof ASCII_FONTS)[number];
export function drawAscii(input: { text: string; font: AsciiFont; width: number }): Promise<string>;
```

- `lorem` mode `generate`: input `{ paragraphs: integer 1..100 = 3, sentences: integer 1..50 = 5, words: integer 1..50 = 10, startWithLorem = true, asHtml = false }`, output `{ text }`, `ui.run: 'submit'`, `persistFields`: all. Alias `lorem-ipsum-generator`. Each paragraph has exactly `sentences` sentences; a sentence has `words` ± 3 words (at least 1). With `startWithLorem` the first sentence is exactly `Lorem ipsum dolor sit amet, consectetur adipiscing elit.` (it replaces the first generated one). Paragraphs are separated by one empty line, or wrapped in `<p>…</p>`, one per line, with `asHtml`.
- `ascii-art` mode `draw`: input `{ text ≤ 500, font = 'standard', width: integer 20..200 = 80 }`, `ui.fields.text.widget: 'textarea'`, output `{ text }`, `urlFields`: `font`, `width`; `persistFields`: `font`, `width`. Alias `ascii-text-drawer`. The schema's font list is a copy in `schema.ts` (schemas import no core values); the tool test compares it with `ASCII_FONTS`. Error code `unsupported-characters` (field `text`) for anything but U+0020..U+007E and line breaks.

- [ ] **Step 1: Write the failing tests**

```ts
const opts = { paragraphs: 3, sentences: 5, words: 10, startWithLorem: true, asHtml: false };
test('lorem: shape', () => {
  const text = generateLorem(opts, seededSource(1));
  const paragraphs = text.split('\n\n');
  expect(paragraphs).toHaveLength(3);
  expect(text.startsWith('Lorem ipsum dolor sit amet, consectetur adipiscing elit. ')).toBe(true);
  for (const p of paragraphs) {
    const sentences = p.split(/(?<=\.) /);
    expect(sentences).toHaveLength(5);
    for (const s of sentences.slice(p === paragraphs[0] ? 1 : 0)) {
      expect(s).toMatch(/^[A-Z][a-z]+( [a-z]+)*\.$/);
      expect(s.split(' ').length).toBeGreaterThanOrEqual(7);
      expect(s.split(' ').length).toBeLessThanOrEqual(13);
    }
  }
});
test('lorem: seeds, HTML, limits', () => {
  expect(generateLorem(opts, seededSource(1))).toBe(generateLorem(opts, seededSource(1)));
  expect(generateLorem(opts, seededSource(1))).not.toBe(generateLorem(opts, seededSource(2)));
  expect(generateLorem({ ...opts, paragraphs: 2, asHtml: true }, seededSource(1))).toMatch(/^<p>Lorem ipsum[^<]*<\/p>\n<p>[^<]*<\/p>$/);
  expect(generateLorem({ ...opts, paragraphs: 1, sentences: 1, words: 1, startWithLorem: false }, seededSource(1))).toMatch(/^[A-Z][a-z]*( [a-z]+){0,3}\.$/);
  expect(generateLorem({ ...opts, paragraphs: 100, sentences: 50, words: 50 }, seededSource(1)).length).toBeLessThan(3_000_000);
});
const STANDARD_HI = ['  _   _ _ ', ' | | | (_)', ' | |_| | |', ' |  _  | |', ' |_| |_|_|', '          '].join('\n');
test('ascii art', async () => {
  expect(await drawAscii({ text: 'Hi', font: 'standard', width: 80 })).toBe(STANDARD_HI);
  for (const font of ASCII_FONTS) {
    const art = await drawAscii({ text: 'Ab 1', font, width: 200 });
    expect(art.split('\n').length).toBeGreaterThan(1);
    expect(art.trim().length).toBeGreaterThan(0);
  }
  const wrapped = await drawAscii({ text: 'several words that do not fit', font: 'standard', width: 40 });
  for (const line of wrapped.split('\n')) expect(line.length).toBeLessThanOrEqual(40);
  expect((await drawAscii({ text: 'a\nb', font: 'standard', width: 80 })).split('\n').length).toBeGreaterThan(8);
  expect(await drawAscii({ text: '', font: 'standard', width: 80 })).toBe('');
});
test.each(['Grüße', '日本', '👋', 'tab\there'])('%j has characters no font can draw', async (text) => {
  await expect(drawAscii({ text, font: 'standard', width: 80 })).rejects.toMatchObject({ code: 'unsupported-characters', field: 'text' });
});
```

- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement `lorem.ts`** with the `lorem-ipsum` package, passing a random function built on `randomFloat(source)`. If the installed version takes no random function, stop and report rather than patching it.
- [ ] **Step 4: Implement `asciiart.ts` and `fonts.ts`** with `figlet`. `fonts.ts` holds one `() => import('figlet/importable-fonts/<Name>.js')` per font id (literal paths, so each font becomes its own chunk); `drawAscii` loads the one font, registers it with `figlet.parseFont` and renders with `figlet.textSync` and `whitespaceBreak`. Use an entry of the package that needs no `fs`, so the same code runs in the browser worker, the server and the CLI. Never call `figlet.loadFont`, `figlet.preloadFonts`, `figlet.text` with an unregistered font or anything else that fetches; `commander` (figlet's command-line dependency) must be in no chunk: add it to `NEVER_SHIPPED`. If a font in the list is missing from the installed package, drop it, name it in the report and keep the rest.
- [ ] **Step 5: Manifests, messages (font names as option labels), aliases, pending list (two slugs).** `LIBRARIES` markers for `figlet` and `lorem-ipsum`. `check-build.ts`: no font chunk is loaded by the page's main thread. README Known limits: ASCII art draws printable ASCII only.
- [ ] **Step 6: Run all checks,** `pnpm openapi:write`, `pnpm e2e`. In the existing network e2e spec: drawing with a second font causes no request to another origin and no blocked request in the console. At 375 px the art scrolls inside its pane, not the page.
- [ ] **Step 7: Commit** `feat(tools): lorem ipsum`, then `feat(tools): ASCII art`.

---

### Task 9: Regex tester and cheat sheet

**Files:** `pnpm new-tool regex --category text --ui custom`; `packages/core/src/regex/{regex.ts,cheatSheet.ts}` (+ tests), manifest, `apps/web/src/tools/regex/{UI.svelte,TestView.svelte,SheetView.svelte,UI.test.ts}`, messages, `tests/e2e/drivers.ts`, `apps/server/src/test/pool.test.ts`, pending list, README (Known limits)

**Interfaces:**
- Produces:

```ts
export type RegexFlag = 'i' | 'm' | 's' | 'u' | 'v' | 'y';
export const MAX_REGEX_MATCHES = 1_000;
export interface RegexMatch {
  index: number; end: number;                      // UTF-16 code units, as JavaScript reports them
  text: string;
  groups: (string | null)[];                       // numbered groups 1..n; null when the group did not take part
  named: { name: string; value: string | null }[];
}
export function testRegex(input: { pattern: string; flags: RegexFlag[]; text: string }):
  { count: number; truncated: boolean; matches: RegexMatch[] };
export interface CheatEntry { id: string; section: 'characters' | 'classes' | 'anchors' | 'quantifiers' | 'groups' | 'lookaround' | 'flags' | 'replacement'; syntax: string; meaning: string }
export const REGEX_CHEAT_SHEET: readonly CheatEntry[];
```

- Mode `test`: input `{ pattern ≤ 1_000, flags: array of the six flags = [], text ≤ 100_000 }`, `heavy: true`, `urlFields`: `flags`; `persistFields`: `flags`. All matches are always listed (the `g` flag is implied and not offered). Alias `regex-tester`. Error codes: `invalid-regex` (field `pattern`, message exactly `The pattern is not a valid regular expression.`), `invalid-flags` (`u` with `v`, or a repeated flag).
- Mode `cheat-sheet`: input `{}`, output `{ entries: CheatEntry[] }`. Alias `regex-memo`. Entry ids are snake_case, unique and stable (`char_dot`, `quant_lazy`, …).

- [ ] **Step 1: Write the failing core tests**

```ts
const run = (pattern: string, text: string, flags: RegexFlag[] = []) => testRegex({ pattern, flags, text });
test('matches with numbered and named groups', () => {
  expect(run('(?<y>\\d{4})-(\\d{2})|(x)', '2026-11 x')).toEqual({ count: 2, truncated: false, matches: [
    { index: 0, end: 7, text: '2026-11', groups: ['2026', '11', null], named: [{ name: 'y', value: '2026' }] },
    { index: 8, end: 9, text: 'x', groups: [null, null, 'x'], named: [{ name: 'y', value: null }] },
  ] });
});
test('empty matches terminate and step by code point', () => {
  expect(run('a*', 'baa').matches.map((m) => [m.index, m.text])).toEqual([[0, ''], [1, 'aa'], [3, '']]);
  expect(run('', '👋', ['u']).matches.map((m) => m.index)).toEqual([0, 2]);
  expect(run('x', '').count).toBe(0);
});
test('flags', () => {
  expect(run('^b', 'a\nb').count).toBe(0);
  expect(run('^b', 'a\nb', ['m']).count).toBe(1);
  expect(run('A', 'aa', ['i']).count).toBe(2);
  expect(run('a', 'ba', ['y']).count).toBe(0);                        // sticky: must match at the start
  for (const flags of [['u', 'v'], ['i', 'i']] as RegexFlag[][])
    expect(() => run('a', 'a', flags)).toThrow(expect.objectContaining({ code: 'invalid-flags', field: 'flags' }));
});
test('too many matches are cut, and said so', () => {
  const out = run('a', 'a'.repeat(5_000));
  expect(out).toMatchObject({ count: 1_000, truncated: true });
  expect(out.matches).toHaveLength(1_000);
});
test.each(['(', '[a', 'a{2,1}', '(?<n>a)(?<n>b)', '\\'])('%j is an invalid pattern, and the message does not quote it', (pattern) => {
  expect(() => run(pattern, 'a')).toThrow(expect.objectContaining({ code: 'invalid-regex', field: 'pattern', message: 'The pattern is not a valid regular expression.' }));
});
test('cheat sheet', () => {
  expect(REGEX_CHEAT_SHEET.length).toBeGreaterThanOrEqual(45);
  expect(new Set(REGEX_CHEAT_SHEET.map((e) => e.id)).size).toBe(REGEX_CHEAT_SHEET.length);
  for (const e of REGEX_CHEAT_SHEET) { expect(e.id).toMatch(/^[a-z][a-z0-9_]*$/); expect(e.meaning.length).toBeLessThanOrEqual(120); }
  for (const section of ['characters', 'classes', 'anchors', 'quantifiers', 'groups', 'lookaround', 'flags', 'replacement'])
    expect(REGEX_CHEAT_SHEET.some((e) => e.section === section)).toBe(true);
});
```

- [ ] **Step 2: The runaway pattern, through the pool** (`pool.test.ts`): `regex`/`test` with pattern `(a+)+$` and text `'a'.repeat(40) + '!'` rejects with the pool's time-limit error after about 5 s, and a `format`/`validate` call sent right after it succeeds. The matching e2e case: the page shows the time-limit message and a second, harmless pattern then works.
- [ ] **Step 3: Run; expect FAIL. Step 4: Implement `regex.ts`** (compile with `g` plus the given flags; after an empty match advance `lastIndex` by one code point when `u` or `v` is set, else by one code unit; stop after `MAX_REGEX_MATCHES`) **and write `cheatSheet.ts`** from scratch: every entry's syntax must be valid for JavaScript (a test compiles each entry's `syntax` where it is a complete pattern).
- [ ] **Step 5: Custom UI.** Two tabs from the two modes. `TestView`: pattern (single line, monospace), six flag checkboxes with their letters and meanings, text; below, the text again with every match wrapped in `<mark>` (built from text nodes, never `innerHTML`; adjacent matches alternate two styles; an empty match shows as a thin marker), a count line that says when the list was cut at 1,000, and a table of matches (index, text, groups). Runs live, 150 ms after a change, through `runMode`. `SheetView`: calls `cheat-sheet` once, groups entries by section, shows `syntax` in monospace with a copy button and the meaning from the message `tool_regex_sheet_<id>`, falling back to the entry's English text. Component tests: marks cover exactly the match ranges for `a|b` on `xaybz`; text containing `<img src=x onerror=alert(1)>` is rendered as text; the German page shows a German meaning; every entry id has a message in both catalogues.
- [ ] **Step 6: Manifest, messages, aliases, pending list (two slugs), e2e driver** for both modes. README Known limits: JavaScript flavour, 1,000 matches, positions in UTF-16 code units, the time limit.
- [ ] **Step 7: Run all checks,** `pnpm openapi:write`, `pnpm e2e`. **Step 8: Commit** `feat(tools): regex tester and cheat sheet`.

---

### Task 10: YAML duplicate keys in linear time

The `yaml` library's `uniqueKeys` check compares every key of a mapping with every other. A valid mapping of 50,000 `kN: 1` lines takes about 14 s to validate, and `? :` lines up to 20 s; both are stopped only by the 5 s limit.

**Files:**
- Modify: `packages/core/src/format/yaml.ts`, `README.md` (Known limits, if it mentions the slowness), `tests/e2e/specs/performance.spec.ts`
- Test: `packages/core/src/format/yaml.keys.test.ts` (new), `apps/server/src/test/pool.test.ts`

**Interfaces:**
- Consumes: `composeYaml` and `readYaml` as they are; the regex runaway input from Task 9 for the e2e time-limit test.

- [ ] **Step 1: Write the failing tests.** (a) `validateFormat('yaml', …)` on 50,000 lines `k<i>: 1` returns `valid: true` in under 2 s, and on the same text with the last key repeated returns `valid: false` with the library's fixed duplicate-key message and the position of the second occurrence. (b) Equivalence, as a fast-check property over small documents built from mappings (block and flow, nested, in sequences) with keys drawn from a small pool of scalars (`a`, `"a"`, `1`, `1.0`, `'1'`, `true`, `null`, `~`, an empty key, `-0`, `0`, a long integer beyond 2^53): the diagnostics of `readYaml` (message, line, column, in order) equal those of a reference `readYaml` copy in the test that still passes `uniqueKeys: true`. (c) Through the pool: 50,000 `? :` lines end in a clean result within the time limit.
- [ ] **Step 2: Run; expect FAIL** on (a) and (c) by time.
- [ ] **Step 3: Implement.** `uniqueKeys: false` in `PARSE_OPTIONS`; after composing, one pass over every mapping of the document with a `Map` per mapping from a key's identity to its first occurrence. Two keys are the same exactly when the library says so: scalar keys with strictly equal values (so `1` and `'1'` differ, `0` and `-0` are equal, `NaN` never equals anything); a collection used as a key equals only itself. Each duplicate becomes one diagnostic at the position the library reported; merge the list with the composer's errors in position order and cap at `MAX_ERRORS`. The pass stops once `MAX_ERRORS` duplicates are found.
- [ ] **Step 4: The e2e time-limit test** in `performance.spec.ts` relied on this slowness (a 50,000-key YAML document). Switch it to the regex runaway pattern from Task 9, which cannot become fast, and keep its assertions (the limit message appears, the page stays usable).
- [ ] **Step 5: Run all checks and `pnpm e2e`.** Report the before and after times for the three inputs. **Step 6: Commit** `fix(format): find duplicate YAML keys in linear time`.

---

### Task 11: Close-out

**Files:** `tests/e2e/specs/{aliases,i18n,layout,secrets}.spec.ts` (the existing alias and network specs), `apps/server/src/test/contract.test.ts`, `packages/cli/src/run.test.ts`, `README.md`, `docs/security-model.md`, `docs/superpowers/plans/2026-11-13-tooly-milestone-2-roadmap.md`

- [ ] **Step 1: Old URLs.** The alias e2e spec covers all seventeen 2C slugs in both locales, each landing on the right tool and mode (and for `ipv4-*` the right tab). `PENDING_LEGACY_SLUGS` holds 34 entries and none of the seventeen.
- [ ] **Step 2: Contract tests.** Every new mode runs through the server contract test and the CLI contract test with exact outputs; no new entry in `EXPECTED_RELAXED` or `RANDOM_OUTPUT` (none of the random modes is `heavy`). If one needs relaxing, stop and report instead.
- [ ] **Step 3: No network, on every new tool.** Extend the network e2e spec: running each new mode's example causes no request to another origin; `mac/lookup` and `ascii-art/draw` load their data from the site's own origin only.
- [ ] **Step 4: Sizes.** From `check-build.ts`' report, list in the README or the report the gzip size of each new worker chunk (vendor table, fonts, slugify's transliteration data). The first-load JS of a tool page must not have grown by more than 2 KiB gzip against `main`; if it has, find what leaked into the main thread.
- [ ] **Step 5: Docs.** README: the tools table gains the nine tools; "Old URLs" gains a Network and a Text table (old slug → tool and mode); Known limits entries from Tasks 2 to 9 are present. `docs/security-model.md`: the regex tester's runaway-pattern handling and the bundled data sets. Roadmap: 2C marked done, with this plan's file name; the MAC row names `oui-data`.
- [ ] **Step 6: Run all checks, `pnpm pins:check`, `pnpm licenses:check`, `pnpm e2e`. Step 7: Commit** `docs: close out Milestone 2C`.
