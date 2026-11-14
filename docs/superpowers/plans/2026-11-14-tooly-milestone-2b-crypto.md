# tooly Milestone 2B Implementation Plan: Crypto

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reach parity for the Crypto category (eight tools, nine old slugs), after closing the YAML worker-memory hole left over from 2A.

**Architecture:** Each tool is a pure function in `packages/core/src/<area>/`, a `schema.ts` + `tool.ts` manifest in `packages/tools`, and the generic form UI (only `otp` gets a custom UI, because its codes change with the clock). Primitives come from WebCrypto or a named library; nothing cryptographic is hand-written. Randomness and time arrive through `Deps`.

**Tech Stack:** unchanged, plus `@noble/hashes`, `bcryptjs`, `otpauth`, `@scure/bip39`, `@zxcvbn-ts/core`, `@zxcvbn-ts/language-common`, `@zxcvbn-ts/language-en`.

**Spec:** `docs/superpowers/specs/2026-11-11-tooly-rewrite-design.md`. Roadmap: `docs/superpowers/plans/2026-11-13-tooly-milestone-2-roadmap.md` (section 2B). How tools are built: `docs/adding-a-tool.md`.

## Global Constraints

- **Clean-room, MIT.** Never open, copy or paraphrase it-tools source, tests or translations. Only its URL slugs may be reused.
- **Parity only.** Nothing from the spec's "Additions from issues" column (argon2, htpasswd, Ed25519, HOTP, hex keys, more AES modes) unless a task names it.
- **No hand-written primitives.** Every hash, MAC, cipher, KDF and key generation is a call into WebCrypto (`globalThis.crypto.subtle`) or a library this plan names. Glue only: encoding, framing, validation.
- **No WebAssembly.** The CSP has no `wasm-unsafe-eval` and stays as it is (`default-src 'self'`, no `unsafe-inline`, no `unsafe-eval`). Never weaken the CSP, auth or netguard to make something work.
- **Dependencies:** licences MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, 0BSD, CC0-1.0, BlueOak-1.0.0 or Unlicense. Exact pins of the newest version pnpm's 1-day release-age gate accepts. Never add `minimumReleaseAgeExclude`. Deny dependency build scripts. Check each library's current docs with context7 before using its API. `pnpm pins:check` and `pnpm licenses:check` must pass. Never add a licence exception or fallback; stop and ask.
- **Core code is pure:** no DOM, no `Date.now()`, no `Math.random()`, no `crypto.getRandomValues()`; time and randomness only through `Deps` (`now()`, `randomBytes(n)`). The one exception is RSA key generation (Task 6), where WebCrypto draws its own randomness.
- **Secrets:** a mode whose input or output is a credential (password, passphrase, key, token, mnemonic, OTP secret) is `secret: true`, declares no `urlFields` or `persistFields`, and its credential inputs use `ui.fields.<name>.widget: 'secret'`. Error messages never contain any part of an input. Secret values are compared in constant time.
- **Text to bytes:** always UTF-8, through one shared function that refuses a lone surrogate with `invalid-unicode` (Task 3).
- **TDD:** failing test first, watch it fail, then implement. A fast-check round-trip property for every encrypt/decrypt or encode/decode pair. Known-answer vectors in this plan were computed with OpenSSL, Node's `node:crypto` or Apache `htpasswd`; tests may use `node:crypto` as an independent oracle, implementations may not.
- **Errors:** `ToolError` with a stable kebab-case `code`; never a bare `Error` for something a user can cause.
- **Bounds:** every string and number in an input schema is bounded. A cost that is not linear in the input gets a bound counted in input units, not time.
- **i18n:** every new message exists in `en.json` and `de.json` with a real German translation; no `[TODO de]` left.
- **Per task, before commit:** `pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build`; `pnpm openapi:write` when a manifest changed; `pnpm e2e` when a tool or UI changed. A new library gets a `LIBRARIES` marker in `apps/web/scripts/check-build.ts` (grep the built worker chunk for it first). A taken-over slug leaves `PENDING_LEGACY_SLUGS` and the pinned pending count in `legacySlugs.test.ts` drops with it.
- **Formatting:** Prettier, 120 characters. Comments explain why.
- **Commits:** conventional-commit style, at least one per task, on branch `milestone-2b`. No AI attribution lines (the commit hook rejects them). Never commit `.superpowers/`, `dist/` or Playwright output. Never push.

## Calls made while planning (please check)

| Call | Why | Cost if wrong |
|---|---|---|
| `bcryptjs` (BSD-3-Clause, pure JS) instead of the roadmap's `hash-wasm` | hash-wasm compiles WebAssembly, which the CSP blocks | Slower hashing; swap the library behind `hashPassword` |
| bcrypt cost 4 to 14, default 10; a hash with a higher cost is refused on verify | Pure JS at cost 14 is about a second; each step doubles it and the call limit is 5 s | Hashes with cost 15+ cannot be verified here |
| bcrypt refuses passwords over 72 bytes | bcrypt ignores everything after byte 72; silently accepting that misleads | Other tools' hashes of longer passwords cannot be verified here |
| New ciphertext format `TLY1`: PBKDF2-HMAC-SHA256 (600,000 iterations), AES-256-GCM, base64 | The old format (MD5 key derivation, CBC, no authentication) should not be produced any more | Outputs are readable only by tooly; a later format gets a new magic and decrypt keeps reading `TLY1` |
| Decrypt also reads OpenSSL `Salted__` with MD5 key derivation and AES-256-CBC only | That is what old AES outputs are | `openssl enc -pbkdf2` output is not readable |
| RSA sizes 2048, 3072, 4096 only, as `type: rsa-2048` etc. | Smaller keys are insecure, larger ones exceed the call limit; `type` leaves room for Ed25519 later | Odd sizes unavailable |
| `digest` returns all eleven algorithms at once | One paste, every hash; the form shows them as a list | API callers get ten digests they did not ask for |
| `otp` gets a third mode, `new-secret`, and a custom UI | A TOTP tool needs a secret to start from, and codes must tick | One more mode to maintain |
| All ten BIP39 word lists, loaded one at a time | Parity with a language choice | Larger worker chunks |
| Password strength uses zxcvbn with the common and English dictionaries; feedback text is English in both locales | The German pack doubles the download | German users read English hints (Known limits) |
| Token settings are not remembered | `secret: true` forbids `persistFields` | Length resets to 64 each visit |
| Result values get a copy button (Task 2) | Hashes and keys are useless without one | None |

## Review Focus

Inputs the spec implies and that no existing test covers. Each has a test in the task named.

1. **A password longer than 72 bytes given to bcrypt.** Expected: `password-too-long` in both modes, counted in UTF-8 bytes, never a hash of the first 72 bytes. → Task 5.
2. **Verifying a hash that declares a huge cost** (`$2b$31$…`). Expected: `cost-too-high` at once, not a five-second timeout or a stuck worker. → Tasks 5 and 11.
3. **Decrypting with the wrong passphrase, or a ciphertext that was cut, altered or wrapped across lines.** Expected: one `decrypt-failed` with one message for every tampering case, never garbage text; line breaks in a pasted ciphertext are ignored; the largest plaintext `encrypt` accepts yields a ciphertext `decrypt` accepts. → Task 7.
4. **Token alphabets that do not divide 256, and no character class selected.** Expected: every character equally likely (no modulo bias); `empty-alphabet` for none. → Task 4.
5. **A mnemonic pasted with capitals, double spaces, line breaks or ideographic spaces.** Expected: the same entropy as the clean form; a wrong word is reported by position, never by its text. → Task 8.

## File Structure

```
packages/core/src/
  format/{yaml.ts,limits.ts,format.ts}   Task 1: token and node bounds
  crypto/encoding.ts        utf8Bytes, encodeBytes, hexToBytes, constantTimeEqual
  hash/hash.ts              digestText, hmacText
  token/token.ts            generateToken
  password/bcrypt.ts        hashPassword, verifyPassword
  keypair/rsa.ts            generateRsaKeyPair
  encrypt/{encrypt.ts,legacy.ts}   TLY1 format; OpenSSL Salted__ reader
  bip39/bip39.ts            generateMnemonic, entropyToMnemonic, mnemonicToEntropy
  otp/totp.ts               totpCodes, verifyTotp, newTotpSecret
  password/strength.ts      analysePassword
packages/tools/src/tools/{hash,token,password-hash,key-pair,encrypt,bip39,otp,password-strength}/{schema.ts,tool.ts,tool.test.ts}
apps/web/src/
  components/ResultView.svelte      copy buttons
  tools/otp/{UI.svelte,GenerateView.svelte,VerifyView.svelte,UI.test.ts}
tests/e2e/{drivers.ts,specs/secrets.spec.ts}
```

Every tool is created with `pnpm new-tool <slug> --category crypto` (plus `--ui custom` for `otp`); the generated core folder is renamed to the path above and the export in `packages/core/src/index.ts` updated, as `docs/adding-a-tool.md` describes.

---

### Task 1: Bound YAML documents by value count

A plain YAML list of 400,000 items (800 KB) exhausts the 256 MB worker heap, and so does an alias fan-out; the server answers with an internal error and the browser worker grows to gigabytes. The `yaml` library needs several hundred bytes per node, so the 1,000,000-character input cap does not bound memory.

**Files:**
- Modify: `packages/core/src/format/{limits.ts,yaml.ts,format.ts}`, `README.md` (Known limits)
- Test: `packages/core/src/format/yaml.limit.test.ts` (new), `apps/server/src/test/pool.test.ts`

**Interfaces:**
- Produces (in `limits.ts`): `MAX_YAML_TOKENS = 300_000`, `MAX_YAML_NODES = 200_000`; `inspectTree` returns `{ nodes: number }` (the expanded node count, aliases counted each time they are used).

- [ ] **Step 1: Reproduce through the pool.** In `pool.test.ts`, run `format`/`convert` (`from: yaml`, `to: json`) on `'- 1\n'.repeat(400_000)`, and the reverse direction (`from: json`, `to: yaml`) on `'[' + '0,'.repeat(399_999) + '0]'`. Assert each rejects with a `ToolError`, not a worker crash. Run; expect FAIL (worker out of memory) for at least the first. The 2A ledger also names an "alias fan-out" case without its input: try anchored collections referenced many times that stay inside the existing character budget (`inspectTree`'s `budget`), in both `to: json` and `to: yaml`. Add a pool test for any shape that crashes the worker; if none does, say so in the report with the shapes tried.
- [ ] **Step 2: Write the failing core tests**

```ts
const list = (n: number) => '- 1\n'.repeat(n);
test('a document with too many values is refused before it is composed', () => {
  expect(() => convertFormat({ from: 'yaml', to: 'json', text: list(400_000), indent: 0 }))
    .toThrow(expect.objectContaining({ code: 'invalid-yaml', message: expect.stringContaining('300000') }));
  expect(validateFormat('yaml', list(400_000))).toMatchObject({ valid: false });
});
test('a large ordinary document still converts', () => {
  const text = Array.from({ length: 30_000 }, (_, i) => `key${String(i)}: some longer value ${String(i)}`).join('\n');
  expect(text.length).toBeGreaterThan(900_000);
  expect(() => convertFormat({ from: 'yaml', to: 'json', text, indent: 0 })).not.toThrow();
});
// Refused today by the character budget; pinned so the node count never loosens it.
test('aliases cannot multiply values past the limit', () => {
  const text = `a: &a [${'x,'.repeat(2_500)}x]\n` + Array.from({ length: 90 }, (_, i) => `k${String(i)}: *a`).join('\n');
  expect(() => convertFormat({ from: 'yaml', to: 'json', text, indent: 0 }))
    .toThrow(expect.objectContaining({ code: 'invalid-yaml' }));
});
test('too many values cannot be written as YAML either', () => {
  const json = '[' + '0,'.repeat(399_999) + '0]';
  expect(() => convertFormat({ from: 'json', to: 'yaml', text: json, indent: 2 }))
    .toThrow(expect.objectContaining({ code: 'output-too-large' }));
});
test('comments and blank lines do not count', () => {
  expect(() => convertFormat({ from: 'yaml', to: 'json', text: '# c\n\n'.repeat(160_000) + 'a: 1\n', indent: 0 })).not.toThrow();
});
```

- [ ] **Step 3: Implement.**
  - `readYaml` first walks `new Lexer().lex(text)` (the `yaml` package's own lexer, a generator, so nothing is stored) and counts every token that is not whitespace, a line break, a comment or a document marker. Above `MAX_YAML_TOKENS` it returns the diagnostic `The document has more than 300000 values and separators; split it` without calling `parseAllDocuments`. Build the number from the constant.
  - `inspectTree` counts nodes while it measures (memoised like `size`, so an alias adds its subtree's count) and throws its existing `invalid-yaml` alias error above `MAX_YAML_NODES`.
  - The path that writes YAML counts the value's nodes before `stringifyYaml` and throws `output-too-large` (message names the count and the limit) above `MAX_YAML_NODES`.
- [ ] **Step 4: Measure, then fix the constants.** With a 256 MB old-generation limit (the pool's), run the worst shapes at the limits: a flat list, a flat mapping, a flow list, a list of one-key mappings, each sized to just pass. If any peaks above 192 MB, lower both constants in steps of 25,000 until none does, and adjust the test texts. Put the table of shape, values and peak heap in the report.
- [ ] **Step 5: Run all checks;** the pool tests from Step 1 pass. README "Known limits" gains one entry: Format Studio, YAML: value limits, both constants by name and file.
- [ ] **Step 6: Commit** `fix(format): bound YAML documents by value count`.

---

### Task 2: Copyable result values

The crypto tools return several values (eleven digests, two keys). `ResultView` shows them but offers no way to copy one.

**Files:** Modify `apps/web/src/components/ResultView.svelte`, `apps/web/messages/{en,de}.json` if a label is missing; Test `apps/web/src/components/ResultView.test.ts`

- [ ] **Step 1: Write failing component tests:**
  - a result `{ md5: 'abc', sha1: 'def' }` renders one copy button per value, each named after its field label (`Copy MD5`); clicking the second writes `'def'` to the clipboard (use the clipboard stub the `CopyButton` tests use);
  - a multi-line string value (`'-----BEGIN X-----\nAAAA\n-----END X-----'`) keeps its line breaks, is rendered as text in a block that wraps, and copies byte-identically;
  - boolean and number values get no button; an empty string gets none;
  - entries of a string list each get a button; table cells get none.
- [ ] **Step 2: Run; expect FAIL. Step 3: Implement** with the shared `CopyButton`. Values stay text, never HTML.
- [ ] **Step 4: Run all checks and `pnpm e2e`.** (The narrow-screen check for long values is in Task 3, the first tool that has one.)
- [ ] **Step 5: Commit** `feat(web): copy buttons for result values`.

---

### Task 3: Hash and HMAC

**Files:** `pnpm new-tool hash --category crypto`; `packages/core/src/crypto/encoding.ts` (+ test), `packages/core/src/hash/hash.ts` (+ test), `packages/tools/src/tools/hash/*`, messages, `legacySlugs.ts`, `check-build.ts`

**Interfaces:**
- Produces:

```ts
// crypto/encoding.ts
export type ByteEncoding = 'hex' | 'base64' | 'base64url' | 'binary';
/** UTF-8 bytes; a lone surrogate is `invalid-unicode` on `field`. */
export function utf8Bytes(text: string, field: string): Uint8Array;
export function encodeBytes(bytes: Uint8Array, encoding: ByteEncoding): string;
/** Even-length hex, either case; otherwise `invalid-hex` on `field`. */
export function hexToBytes(hex: string, field: string): Uint8Array;
export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean;
// hash/hash.ts
export type HashAlgorithm = 'md5' | 'sha1' | 'sha224' | 'sha256' | 'sha384' | 'sha512'
  | 'sha3-224' | 'sha3-256' | 'sha3-384' | 'sha3-512' | 'ripemd160';
export function digestText(input: { text: string; encoding: ByteEncoding }): Record<HashAlgorithm, string>;
export function hmacText(input: { text: string; key: string; algorithm: HashAlgorithm; encoding: ByteEncoding }): string;
```

- Mode `digest`: input `{ text ≤ 1_000_000, encoding = 'hex' }`, output one string field per algorithm, `heavy: true`, `urlFields`/`persistFields`: `encoding`. Alias `hash-text`.
- Mode `hmac`: input `{ text ≤ 1_000_000, key ≤ 1_024 (secret widget), algorithm = 'sha256', encoding = 'hex' }`, output `{ mac }`, `secret: true`, `heavy: true`. Alias `hmac-generator`.
- The schema's algorithm list is a `Record<HashAlgorithm, true>` in `schema.ts` (the JWT tool's pattern), so it carries no core code.

- [ ] **Step 1: Write failing tests**

```ts
test('digests of "abc"', () => {
  expect(digestText({ text: 'abc', encoding: 'hex' })).toEqual({
    md5: '900150983cd24fb0d6963f7d28e17f72',
    sha1: 'a9993e364706816aba3e25717850c26c9cd0d89d',
    sha224: '23097d223405d8228642a477bda255b32aadbce4bda0b3f7e36c9da7',
    sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    sha384: 'cb00753f45a35e8bb5a03d699ac65007272c32ab0eded1631a8b605a43ff5bed8086072ba1e7cc2358baeca134c825a7',
    sha512: 'ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f',
    'sha3-224': 'e642824c3f8cf24ad09234ee7d3c766fc9a3a5168d0c94ad73b46fdf',
    'sha3-256': '3a985da74fe225b2045c172d6bd390bd855f086e3e9d525b46bfe24511431532',
    'sha3-384': 'ec01498288516fc926459f58e2c6ad8df9b473cb0fc08c2596da7cf0e49be4b298d88cea927ac7f539f1edf228376d25',
    'sha3-512': 'b751850b1a57168a5693cd924b6b096e08f621827444f70d884f5d0240d2712e10e116e9192af3c91a7ec57647e3934057340b4cf408d5a56592f8274eec53f0',
    ripemd160: '8eb208f7e05d987a9b044a8e98c6b087f15a0bfc',
  });
});
test('empty text, UTF-8 and encodings', () => {
  expect(digestText({ text: '', encoding: 'hex' }).md5).toBe('d41d8cd98f00b204e9800998ecf8427e');
  expect(digestText({ text: '👋', encoding: 'hex' }).sha256).toBe('1d0452e3d194cc7950909b578c611d5ad4cd15105c6aeefc38ce213240ffc457');
  expect(digestText({ text: 'abc', encoding: 'base64' }).sha256).toBe('ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0=');
  expect(digestText({ text: 'abc', encoding: 'base64url' }).sha256).toBe('ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0');
  expect(encodeBytes(new Uint8Array([0x0f, 0xa0]), 'binary')).toBe('0000111110100000');
});
test('HMAC', () => {
  const text = 'The quick brown fox jumps over the lazy dog';
  expect(hmacText({ text, key: 'key', algorithm: 'sha256', encoding: 'hex' }))
    .toBe('f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8');
  expect(hmacText({ text, key: 'key', algorithm: 'md5', encoding: 'hex' })).toBe('80070713463e7749b90c2dc24911e275');
});
test('a lone surrogate is refused, in text and in key', () => {
  expect(() => digestText({ text: '\ud83d', encoding: 'hex' })).toThrow(expect.objectContaining({ code: 'invalid-unicode', field: 'text' }));
  expect(() => hmacText({ text: 'a', key: '\ud83d', algorithm: 'sha256', encoding: 'hex' }))
    .toThrow(expect.objectContaining({ code: 'invalid-unicode', field: 'key' }));
});
test('hexToBytes and constantTimeEqual', () => {
  expect(hexToBytes('00fF', 'entropy')).toEqual(new Uint8Array([0, 255]));
  for (const bad of ['0', 'zz', '0x00', ' 00']) expect(() => hexToBytes(bad, 'entropy')).toThrow(expect.objectContaining({ code: 'invalid-hex' }));
  expect(constantTimeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true);
  expect(constantTimeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 3]))).toBe(false);
  expect(constantTimeEqual(new Uint8Array([1]), new Uint8Array([1, 2]))).toBe(false);
});
```

Property: for every algorithm and any byte string, `hmacText` and each `digestText` field equal `node:crypto`'s result.

- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement** with `@noble/hashes` (MD5 and RIPEMD-160 come from its legacy module; `hmac` from its HMAC module). `utf8Bytes` reuses the codec layer's lone-surrogate check if one is exported, else moves it here and the codec imports it. `constantTimeEqual` XORs every byte of equal-length inputs and never returns early.
- [ ] **Step 4: Manifest, messages (name, description, two modes, every field, every output field, option labels for `encoding`), aliases, pending list.** No custom UI.
- [ ] **Step 5: Run all checks,** `pnpm openapi:write`, `pnpm e2e`; add the `@noble/hashes` marker to `LIBRARIES`. In `layout.spec.ts`: at 375 px the `digest` result (a 128-character SHA-512 value) causes no sideways page scroll and every copy button is reachable.
- [ ] **Step 6: Commit** `feat(tools): hash and HMAC`.

---

### Task 4: Token generator

**Files:** `pnpm new-tool token --category crypto`; `packages/core/src/token/token.ts` (+ test), manifest, messages, pending list

**Interfaces:**
- Produces: `generateToken(input: { length: number; uppercase: boolean; lowercase: boolean; numbers: boolean; symbols: boolean }, deps: { randomBytes(n: number): Uint8Array }): string` (use the deps parameter type `generateIds` already uses).
- Mode `generate`: input `{ length: integer 1..512 = 64, uppercase = true, lowercase = true, numbers = true, symbols = false }`, output `{ token }`, `secret: true`. Alias `token-generator`.
- Symbols, exactly these 32: ``!"#$%&'()*+,-./:;<=>?@[\]^_`{|}~``.

- [ ] **Step 1: Write the failing test**

```ts
const cycle = (): { randomBytes(n: number): Uint8Array } => {
  let next = 0;
  return { randomBytes: (n) => Uint8Array.from({ length: n }, () => next++ % 256) };
};
const only = (cls: 'uppercase' | 'lowercase' | 'numbers' | 'symbols', length: number) =>
  ({ length, uppercase: false, lowercase: false, numbers: false, symbols: false, [cls]: true });
test('every character is equally likely (no modulo bias)', () => {
  // 26 letters: bytes 0..233 are used (9 per letter), 234..255 are thrown away.
  const out = generateToken(only('lowercase', 234), cycle());
  const counts = new Map<string, number>();
  for (const ch of out) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  expect([...counts.values()]).toEqual(Array.from({ length: 26 }, () => 9));
});
test('length and alphabets', () => {
  expect(generateToken(only('numbers', 512), createFixedDeps())).toMatch(/^\d{512}$/);
  expect(generateToken(only('symbols', 64), createFixedDeps())).toMatch(/^[!-/:-@[-`{-~]{64}$/);
  const all = generateToken({ length: 400, uppercase: true, lowercase: true, numbers: true, symbols: true }, createFixedDeps());
  for (const re of [/[A-Z]/, /[a-z]/, /\d/, /[!-/:-@[-`{-~]/]) expect(all).toMatch(re);
});
test('same seed, same token; no class selected is an error', () => {
  expect(generateToken(only('lowercase', 20), createFixedDeps({ seed: 7 }))).toBe(generateToken(only('lowercase', 20), createFixedDeps({ seed: 7 })));
  expect(() => generateToken({ length: 8, uppercase: false, lowercase: false, numbers: false, symbols: false }, createFixedDeps()))
    .toThrow(expect.objectContaining({ code: 'empty-alphabet' }));
});
```

- [ ] **Step 2: Run; expect FAIL. Step 3: Implement** with rejection sampling: a byte is used only when it is below the largest multiple of the alphabet size that fits in 256; request bytes in batches.
- [ ] **Step 4: Manifest, messages, alias, pending list.** The form submits on a button (the default for `secret`), which doubles as "generate another".
- [ ] **Step 5: Run all checks,** `pnpm openapi:write`, `pnpm e2e`.
- [ ] **Step 6: Commit** `feat(tools): token generator`.

---

### Task 5: Password hashing (bcrypt)

**Files:** `pnpm new-tool password-hash --category crypto`; `packages/core/src/password/bcrypt.ts` (+ test), manifest, messages, pending list, `check-build.ts`, README (Known limits)

**Interfaces:**
- Consumes: `utf8Bytes` (Task 3).
- Produces: `BCRYPT_MIN_COST = 4`, `BCRYPT_MAX_COST = 14`; `hashPassword(input: { password: string; cost: number }, deps): string`; `verifyPassword(input: { password: string; hash: string }): boolean`.
- Modes `hash` (input `{ password ≤ 256 (secret widget), cost: integer 4..14 = 10 }`, output `{ hash }`) and `verify` (input `{ password ≤ 256 (secret widget), hash ≤ 100 }`, output `{ matches: boolean }`). Both `secret: true`, `heavy: true`. Alias `bcrypt` → `hash`.

- [ ] **Step 1: Write the failing test**

```ts
// Reference hashes made with Apache htpasswd.
const H4 = '$2y$04$cAWqg/SwxXzTDo/eUR.9f.6JbkB3QSb4bYGNhD35kDj17iaIJWrHC'; // "correct horse"
const H10 = '$2y$10$2treNCu3dSqOR73rZCtQuugDhTH3pRuCBbrKijeeIc73LlFJ0xPDC'; // "pässword👋"
test('verifies reference hashes', () => {
  expect(verifyPassword({ password: 'correct horse', hash: H4 })).toBe(true);
  expect(verifyPassword({ password: 'correct horsf', hash: H4 })).toBe(false);
  expect(verifyPassword({ password: 'pässword👋', hash: H10 })).toBe(true);
});
test('hashes with injected salt and verifies its own output', () => {
  const hash = hashPassword({ password: 'correct horse', cost: 4 }, createFixedDeps({ seed: 3 }));
  expect(hash).toMatch(/^\$2b\$04\$[./A-Za-z0-9]{53}$/);
  expect(hash).toBe(hashPassword({ password: 'correct horse', cost: 4 }, createFixedDeps({ seed: 3 })));
  expect(hash).not.toBe(hashPassword({ password: 'correct horse', cost: 4 }, createFixedDeps({ seed: 4 })));
  expect(verifyPassword({ password: 'correct horse', hash })).toBe(true);
});
test('passwords over 72 bytes are refused, counted in UTF-8 bytes', () => {
  expect(() => hashPassword({ password: 'a'.repeat(72), cost: 4 }, createFixedDeps())).not.toThrow();
  expect(() => hashPassword({ password: '👋'.repeat(18), cost: 4 }, createFixedDeps())).not.toThrow();
  for (const password of ['a'.repeat(73), '👋'.repeat(18) + 'a'])
    expect(() => hashPassword({ password, cost: 4 }, createFixedDeps()))
      .toThrow(expect.objectContaining({ code: 'password-too-long', field: 'password' }));
  expect(() => verifyPassword({ password: 'a'.repeat(73), hash: H4 })).toThrow(expect.objectContaining({ code: 'password-too-long' }));
});
test('a hash that asks for too much work is refused before any work', () => {
  const started = performance.now();
  expect(() => verifyPassword({ password: 'x', hash: H4.replace('$04$', '$31$') }))
    .toThrow(expect.objectContaining({ code: 'cost-too-high', field: 'hash' }));
  expect(performance.now() - started).toBeLessThan(100);
});
test.each(['', 'nope', '$2b$10$short', '$1$abc$def', H4.slice(0, -1), H4 + 'x', H4.replace('$04$', '$4$')])('%j is not a bcrypt hash', (hash) => {
  expect(() => verifyPassword({ password: 'x', hash })).toThrow(expect.objectContaining({ code: 'invalid-hash', field: 'hash' }));
});
```

- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement** with `bcryptjs`' synchronous functions (the call already runs in a worker). Build the salt string yourself from `deps.randomBytes(16)` with the library's bcrypt-base64 encoder, version `$2b$`; never call the library's own salt generator (it reads the global random source). Validate the hash with `/^\$2[aby]\$(\d{2})\$[./A-Za-z0-9]{53}$/` and its cost against the two constants before calling the library.
- [ ] **Step 4: Measure** `hashPassword` at cost 14 in Node and through the browser worker (e2e or the dev server): record both times. If either exceeds 2.5 s, lower `BCRYPT_MAX_COST` by one and re-measure; say so in the report.
- [ ] **Step 5: Manifest, messages, alias, pending list;** README Known limits: cost range, 72-byte rule, accepted prefixes (`$2a$`, `$2b$`, `$2y$`). `LIBRARIES` marker for `bcryptjs`.
- [ ] **Step 6: Run all checks,** `pnpm openapi:write`, `pnpm e2e`.
- [ ] **Step 7: Commit** `feat(tools): bcrypt password hashing`.

---

### Task 6: RSA key pairs

**Files:** `pnpm new-tool key-pair --category crypto`; `packages/core/src/keypair/rsa.ts` (+ test), manifest, messages, pending list

**Interfaces:**
- Produces: `type KeyPairType = 'rsa-2048' | 'rsa-3072' | 'rsa-4096'`; `generateRsaKeyPair(input: { type: KeyPairType }): Promise<{ publicKey: string; privateKey: string }>`.
- Mode `generate`: input `{ type = 'rsa-2048' }`, output `{ publicKey, privateKey }`, `secret: true`, `heavy: true`. Alias `rsa-key-pair-generator`.

- [ ] **Step 1: Write the failing test**

```ts
const der = (pem: string) => Uint8Array.from(atob(pem.replace(/-----[^-]+-----|\s/g, '')), (c) => c.charCodeAt(0));
const alg = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
test('a generated pair is PEM, has the requested size and works together', async () => {
  const { publicKey, privateKey } = await generateRsaKeyPair({ type: 'rsa-2048' });
  expect(publicKey).toMatch(/^-----BEGIN PUBLIC KEY-----\n([A-Za-z0-9+/=]{1,64}\n)+-----END PUBLIC KEY-----\n$/);
  expect(privateKey).toMatch(/^-----BEGIN PRIVATE KEY-----\n([A-Za-z0-9+/=]{1,64}\n)+-----END PRIVATE KEY-----\n$/);
  const pub = await crypto.subtle.importKey('spki', der(publicKey), alg, true, ['verify']);
  const priv = await crypto.subtle.importKey('pkcs8', der(privateKey), alg, false, ['sign']);
  expect((pub.algorithm as RsaHashedKeyAlgorithm).modulusLength).toBe(2048);
  const data = new TextEncoder().encode('tooly');
  expect(await crypto.subtle.verify(alg, pub, await crypto.subtle.sign(alg, priv, data), data)).toBe(true);
});
test('two calls give different keys; 4096 bits is honoured', async () => {
  const [a, b] = await Promise.all([generateRsaKeyPair({ type: 'rsa-2048' }), generateRsaKeyPair({ type: 'rsa-2048' })]);
  expect(a.privateKey).not.toBe(b.privateKey);
  const big = await generateRsaKeyPair({ type: 'rsa-4096' });
  const pub = await crypto.subtle.importKey('spki', der(big.publicKey), alg, true, ['verify']);
  expect((pub.algorithm as RsaHashedKeyAlgorithm).modulusLength).toBe(4096);
}, 60_000);
```

- [ ] **Step 2: Run; expect FAIL. Step 3: Implement** with `crypto.subtle.generateKey` (public exponent 65537, extractable) and `exportKey('spki' | 'pkcs8')`; PEM lines of 64 characters, `\n` line ends, trailing newline. A comment says why this function takes no `Deps` (WebCrypto offers no seedable key generation).
- [ ] **Step 4: Manifest, messages (option labels `RSA 2048 bit` …), alias, pending list.** Generate `rsa-4096` ten times through the browser worker and record the slowest; the 5 s limit gives the existing timeout error, which is the accepted outcome on a slow device (README Known limits).
- [ ] **Step 5: Run all checks,** `pnpm openapi:write`, `pnpm e2e` (the contract test compares API, CLI and browser output byte for byte; this mode's output is random, so exclude it the way the `id` and `jwt sign` modes are handled, or extend that mechanism and say how).
- [ ] **Step 6: Commit** `feat(tools): RSA key pair generator`.

---

### Task 7: Encrypt and decrypt (AES)

**Files:** `pnpm new-tool encrypt --category crypto`; `packages/core/src/encrypt/{encrypt.ts,legacy.ts}` (+ tests), manifest, messages, pending list, README (Known limits), `docs/security-model.md`

**Interfaces:**
- Consumes: `utf8Bytes` (Task 3), `encodeBase64`/`decodeBase64` (`packages/core/src/base64.ts`), MD5 from `@noble/hashes`.
- Produces: `encryptText(input: { text: string; passphrase: string }, deps): Promise<string>`; `decryptText(input: { ciphertext: string; passphrase: string }): Promise<{ text: string; format: 'tooly-v1' | 'openssl-legacy' }>`; `PBKDF2_ITERATIONS = 600_000`.
- Modes `encrypt` (input `{ text ≤ 1_000_000, passphrase 1..1_024 (secret widget) }`, output `{ ciphertext }`) and `decrypt` (input `{ ciphertext ≤ 4_100_000, passphrase 1..1_024 (secret widget) }`, output `{ text, format }`). Both `secret: true`, `heavy: true`. Alias `encryption` → `encrypt`.

**Format `TLY1`** (all of it base64, standard alphabet, padded):

```
"TLY1" (4 bytes) | salt (16) | iv (12) | AES-256-GCM ciphertext | tag (16)
key = PBKDF2-HMAC-SHA256(UTF-8 passphrase, salt, 600,000 iterations, 32 bytes)
additional authenticated data = the 4 magic bytes
salt and iv = deps.randomBytes(16), deps.randomBytes(12), in that order
```

**Legacy read-only format:** `"Salted__" (8) | salt (8) | AES-256-CBC ciphertext, PKCS#7`. Key (32) and IV (16) are the first 48 bytes of `D1 | D2 | D3` with `D1 = MD5(passphrase | salt)`, `Dn = MD5(Dn-1 | passphrase | salt)`.

- [ ] **Step 1: Write the failing test**

```ts
import { createDecipheriv, pbkdf2Sync } from 'node:crypto';
const enc = (text: string, passphrase = 'correct-horse', seed = 1) => encryptText({ text, passphrase }, createFixedDeps({ seed }));
const failed = expect.objectContaining({ code: 'decrypt-failed', message: 'Wrong passphrase, or the ciphertext was changed.' });

test('round trip, and the framing is the documented one', async () => {
  const ciphertext = await enc('hello 👋');
  expect(await decryptText({ ciphertext, passphrase: 'correct-horse' })).toEqual({ text: 'hello 👋', format: 'tooly-v1' });
  const raw = Buffer.from(ciphertext, 'base64');
  expect(raw.subarray(0, 4).toString('latin1')).toBe('TLY1');
  const key = pbkdf2Sync('correct-horse', raw.subarray(4, 20), 600_000, 32, 'sha256');
  const d = createDecipheriv('aes-256-gcm', key, raw.subarray(20, 32));
  d.setAAD(raw.subarray(0, 4));
  d.setAuthTag(raw.subarray(-16));
  expect(Buffer.concat([d.update(raw.subarray(32, -16)), d.final()]).toString()).toBe('hello 👋');
});
test('same seed gives the same ciphertext, another seed a different one', async () => {
  expect(await enc('a')).toBe(await enc('a'));
  expect(await enc('a', 'correct-horse', 2)).not.toBe(await enc('a'));
});
test('reads the OpenSSL legacy format', async () => {
  // printf 'hello tooly' | openssl enc -aes-256-cbc -md md5 -S 0102030405060708 -pass pass:correct-horse, with the header prepended
  expect(await decryptText({ ciphertext: 'U2FsdGVkX18BAgMEBQYHCMmg1GuNYt9I1Lso4fz9jhk=', passphrase: 'correct-horse' }))
    .toEqual({ text: 'hello tooly', format: 'openssl-legacy' });
  await expect(decryptText({ ciphertext: 'U2FsdGVkX18BAgMEBQYHCMmg1GuNYt9I1Lso4fz9jhk=', passphrase: 'wrong' })).rejects.toThrow(failed);
});
test('every kind of tampering gives the same error', async () => {
  const good = Buffer.from(await enc('some secret text'), 'base64');
  await expect(decryptText({ ciphertext: good.toString('base64'), passphrase: 'wrong' })).rejects.toThrow(failed);
  for (const index of [4, 20, 32, good.length - 1]) { // salt, iv, body, tag
    const bad = Buffer.from(good);
    bad[index] = bad[index]! ^ 1;
    await expect(decryptText({ ciphertext: bad.toString('base64'), passphrase: 'correct-horse' })).rejects.toThrow(failed);
  }
  await expect(decryptText({ ciphertext: good.subarray(0, -1).toString('base64'), passphrase: 'correct-horse' })).rejects.toThrow(failed);
});
test.each(['', '!!!', 'AAAA', Buffer.from('TLY2' + 'x'.repeat(60)).toString('base64'), Buffer.from('TLY1short').toString('base64'),
  Buffer.from('Salted__12345678' + 'x'.repeat(15)).toString('base64')])('%j is not a ciphertext', async (ciphertext) => {
  await expect(decryptText({ ciphertext, passphrase: 'p' })).rejects.toThrow(expect.objectContaining({ code: 'invalid-ciphertext', field: 'ciphertext' }));
});
test('line breaks and spaces in a pasted ciphertext are ignored', async () => {
  const wrapped = (await enc('x'.repeat(200))).replace(/(.{64})/g, '$1\r\n') + '  \n';
  expect((await decryptText({ ciphertext: wrapped, passphrase: 'correct-horse' })).text).toBe('x'.repeat(200));
});
test('the largest accepted text gives a ciphertext the decrypt schema accepts', async () => {
  const ciphertext = await enc('\u{ffff}'.repeat(1_000_000)); // 3 bytes per character, the worst case
  expect(ciphertext.length).toBeLessThanOrEqual(4_100_000);
  expect((await decryptText({ ciphertext, passphrase: 'correct-horse' })).text).toHaveLength(1_000_000);
});
```

Property (5 runs, because each derives a key): any string without lone surrogates and any passphrase of 1 to 64 characters round-trips. `tool.test.ts` asserts the `decrypt` schema's `ciphertext` bound is at least the longest output of `encrypt`.

- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement** with `crypto.subtle` (`PBKDF2` → `deriveKey`, `AES-GCM` with `additionalData`, `AES-CBC` for the legacy reader). `decryptText` strips ASCII whitespace, decodes base64, and dispatches on the first bytes. Everything that fails after the header parsed (authentication, padding, text that is not valid UTF-8 under a fatal `TextDecoder`) becomes the one `decrypt-failed`; nothing from the library's error reaches the message. A `TLY1` input shorter than 48 bytes (header, salt, IV and tag) is `invalid-ciphertext`, as is a legacy body that is not a non-empty multiple of 16 bytes.
- [ ] **Step 4: Manifest, messages** (option labels for `format`: "tooly v1 (authenticated)", "OpenSSL legacy (not authenticated)"), alias, pending list. README Known limits: the format, what decrypt reads, that the legacy format cannot detect every wrong passphrase, that TripleDES, RC4 and Rabbit are gone. `docs/security-model.md`: the format block above.
- [ ] **Step 5: Run all checks,** `pnpm openapi:write`, `pnpm e2e`. Record the time of one `encrypt` call in Node and in the browser worker.
- [ ] **Step 6: Commit** `feat(tools): AES encryption with a passphrase`.

---

### Task 8: BIP39 mnemonics

**Files:** `pnpm new-tool bip39 --category crypto`; `packages/core/src/bip39/bip39.ts` (+ test), manifest, messages, pending list, `check-build.ts`

**Interfaces:**
- Consumes: `hexToBytes`, `encodeBytes` (Task 3).
- Produces:

```ts
export type Bip39Language = 'english' | 'czech' | 'french' | 'italian' | 'japanese' | 'korean' | 'portuguese'
  | 'simplified-chinese' | 'spanish' | 'traditional-chinese';
export function generateMnemonic(input: { words: number; language: Bip39Language }, deps): Promise<{ mnemonic: string; entropy: string }>;
export function entropyToMnemonic(input: { entropy: string; language: Bip39Language }): Promise<string>;
export function mnemonicToEntropy(input: { mnemonic: string; language: Bip39Language }): Promise<string>;
```

- Modes: `generate` (`{ words: integer 12..24, multiple of 3, = 12; language = 'english' }` → `{ mnemonic, entropy }`), `from-entropy` (`{ entropy ≤ 64, language }` → `{ mnemonic }`), `to-entropy` (`{ mnemonic ≤ 1_000 (textarea, secret widget not used so the words stay readable), language }` → `{ entropy }`). All `secret: true`. Alias `bip39-generator` → `generate`. Entropy is lower-case hex.

- [ ] **Step 1: Write the failing test**

```ts
const V = [
  ['00000000000000000000000000000000', 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'],
  ['7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f', 'legal winner thank year wave sausage worth useful legal winner thank yellow'],
  ['ffffffffffffffffffffffffffffffff', 'zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo wrong'],
] as const;
test.each(V)('vector %s', async (entropy, mnemonic) => {
  expect(await entropyToMnemonic({ entropy, language: 'english' })).toBe(mnemonic);
  expect(await mnemonicToEntropy({ mnemonic, language: 'english' })).toBe(entropy);
});
test('pasted mnemonics are normalised', async () => {
  const messy = '  Legal  WINNER thank\nyear wave\tsausage worth useful legal winner thank yellow \n';
  expect(await mnemonicToEntropy({ mnemonic: messy, language: 'english' })).toBe(V[1][0]);
});
test('Japanese uses the ideographic space and reads either', async () => {
  const mnemonic = await entropyToMnemonic({ entropy: V[1][0], language: 'japanese' });
  expect(mnemonic.split('　')).toHaveLength(12);
  expect(await mnemonicToEntropy({ mnemonic, language: 'japanese' })).toBe(V[1][0]);
  expect(await mnemonicToEntropy({ mnemonic: mnemonic.replaceAll('　', ' ').normalize('NFC'), language: 'japanese' })).toBe(V[1][0]);
});
test('generate uses the injected randomness', async () => {
  const a = await generateMnemonic({ words: 24, language: 'english' }, createFixedDeps({ seed: 5 }));
  expect(a.mnemonic.split(' ')).toHaveLength(24);
  expect(a.entropy).toMatch(/^[0-9a-f]{64}$/);
  expect(await mnemonicToEntropy({ mnemonic: a.mnemonic, language: 'english' })).toBe(a.entropy);
  expect(a).toEqual(await generateMnemonic({ words: 24, language: 'english' }, createFixedDeps({ seed: 5 })));
});
test('errors name the problem, never a word', async () => {
  const bad = (mnemonic: string) => mnemonicToEntropy({ mnemonic, language: 'english' });
  await expect(bad('abandon abandon')).rejects.toThrow(expect.objectContaining({ code: 'invalid-mnemonic', message: expect.stringContaining('12, 15, 18, 21 or 24') }));
  const unknown = await bad(V[0][1].replace('about', 'xyzzyq')).catch((e: unknown) => e as Error);
  expect(unknown).toMatchObject({ code: 'invalid-mnemonic', message: expect.stringContaining('word 12') });
  expect(unknown.message).not.toContain('xyzzyq');
  await expect(bad(V[0][1].replace('about', 'abandon'))).rejects.toThrow(expect.objectContaining({ code: 'invalid-mnemonic', message: expect.stringContaining('checksum') }));
  for (const entropy of ['', '00', '0'.repeat(33), '0'.repeat(66), 'zz'.repeat(16)])
    await expect(entropyToMnemonic({ entropy, language: 'english' })).rejects.toThrow(expect.objectContaining({ field: 'entropy' }));
});
```

Property: for every language and every entropy of 16, 20, 24, 28 or 32 bytes, `mnemonicToEntropy(entropyToMnemonic(e))` equals `e`.

- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement** with `@scure/bip39`; each word list is a dynamic `import()` so only the chosen language loads. Normalise input with NFKD, lower-case it, split on any Unicode whitespace run; join with U+3000 for Japanese, a space otherwise. Check word count and unknown words yourself (for position-only messages) before the library's checksum validation. An entropy of the wrong length is `invalid-entropy`; wrong characters are `invalid-hex` (from `hexToBytes`).
- [ ] **Step 4: Manifest, messages (language option labels in both locales), alias, pending list.** `LIBRARIES` marker for `@scure/bip39`; record the gzip size of each word-list chunk.
- [ ] **Step 5: Run all checks,** `pnpm openapi:write`, `pnpm e2e`.
- [ ] **Step 6: Commit** `feat(tools): BIP39 mnemonics`.

---

### Task 9: One-time passwords (TOTP)

**Files:** `pnpm new-tool otp --category crypto --ui custom`; `packages/core/src/otp/totp.ts` (+ test), manifest, `apps/web/src/tools/otp/{UI.svelte,GenerateView.svelte,VerifyView.svelte,UI.test.ts}`, `tests/e2e/drivers.ts`, messages, pending list, `check-build.ts`

**Interfaces:**
- Produces:

```ts
export type TotpAlgorithm = 'sha1' | 'sha256' | 'sha512';
interface TotpParams { secret: string; algorithm: TotpAlgorithm; digits: number; period: number }
export function totpCodes(input: TotpParams, deps): { previous: string; current: string; next: string; remainingSeconds: number };
export function verifyTotp(input: TotpParams & { code: string; window: number }, deps): { valid: boolean; delta?: number };
export function newTotpSecret(deps): { secret: string };
```

- Modes: `generate` (`{ secret ≤ 256 (secret widget), algorithm = 'sha1', digits: integer 6..8 = 6, period: integer 1..300 = 30 }`), `verify` (the same plus `code` matching `/^\d{6,8}$/` and `window: integer 0..10 = 1`), `new-secret` (no input → `{ secret }`, 20 random bytes as 32 base32 characters). All `secret: true`. Alias `otp-generator` → `generate`.

- [ ] **Step 1: Write the failing core test** (RFC 6238 and RFC 4226 vectors)

```ts
const at = (seconds: number) => createFixedDeps({ now: new Date(seconds * 1000) });
const S1 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // "12345678901234567890"
const S256 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZA====';
const S512 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNA=';
const p = (secret: string, algorithm: TotpAlgorithm = 'sha1', digits = 6) => ({ secret, algorithm, digits, period: 30 });
test('codes at T=59', () => {
  expect(totpCodes(p(S1), at(59))).toEqual({ previous: '755224', current: '287082', next: '359152', remainingSeconds: 1 });
  expect(totpCodes(p(S1, 'sha1', 8), at(59)).current).toBe('94287082');
  expect(totpCodes(p(S256, 'sha256', 8), at(59)).current).toBe('46119246');
  expect(totpCodes(p(S512, 'sha512', 8), at(59)).current).toBe('90693936');
  expect(totpCodes(p(S1, 'sha1', 8), at(1_111_111_109)).current).toBe('07081804');
  expect(totpCodes(p(S1), at(60)).remainingSeconds).toBe(30);
});
test('secrets are read leniently', () => {
  const messy = 'gezd gnbv gy3t qojq gezd gnbv gy3t qojq';
  expect(totpCodes(p(messy), at(59)).current).toBe('287082');
  expect(totpCodes(p(S256.replaceAll('=', ''), 'sha256', 8), at(59)).current).toBe('46119246');
});
test.each(['', '1', 'GEZD!', 'ÄÖ'])('%j is not a secret', (secret) => {
  const error = (() => { try { totpCodes(p(secret), at(59)); } catch (e) { return e as Error; } })();
  expect(error).toMatchObject({ code: 'invalid-secret', field: 'secret' });
});
test('verify', () => {
  const v = (code: string, window: number) => verifyTotp({ ...p(S1), code, window }, at(59));
  expect(v('287082', 0)).toEqual({ valid: true, delta: 0 });
  expect(v('755224', 1)).toEqual({ valid: true, delta: -1 });
  expect(v('359152', 1)).toEqual({ valid: true, delta: 1 });
  expect(v('755224', 0)).toEqual({ valid: false });
  expect(v('94287082', 1)).toEqual({ valid: false }); // right code for 8 digits, wrong length here
});
test('a new secret is 20 bytes of injected randomness', () => {
  const { secret } = newTotpSecret(createFixedDeps({ seed: 9 }));
  expect(secret).toMatch(/^[A-Z2-7]{32}$/);
  expect(newTotpSecret(createFixedDeps({ seed: 9 })).secret).toBe(secret);
});
```

- [ ] **Step 2: Run; expect FAIL. Step 3: Implement** with `otpauth` (`TOTP`, `Secret`), passing `deps.now()` as the timestamp everywhere. Strip spaces and `=`, upper-case, and check the base32 alphabet yourself so the error never quotes the secret. Verification compares codes in constant time (confirm in the library's docs that its `validate` does; otherwise compare with `constantTimeEqual` over each code in the window).
- [ ] **Step 4: Component tests first, then the custom UI** (structure of `apps/web/src/tools/jwt/`):
  - Generate view: `SecretInput` for the secret, a "New secret" button that runs `new-secret` and fills it, selects for algorithm, digits and period; the three codes with copy buttons, the current one prominent; a progress bar and "N s" text for the remaining time.
  - The view re-runs `generate` when the inputs change and when the remaining time reaches zero; the countdown is a one-second timer in the component, cleared on destroy. Test with fake timers: after advancing past the period the shown code changes without input.
  - Verify view: the same parameters plus code and window; shows "Valid (this period)", "Valid (N periods earlier/later)" or "Not valid".
  - The secret and the codes reach neither the URL nor storage (test as the JWT UI tests do).
  - An invalid secret shows the field error; an empty secret shows no codes and no error.
  - Add the e2e driver.
- [ ] **Step 5: Messages, alias, pending list,** `LIBRARIES` marker for `otpauth`.
- [ ] **Step 6: Run all checks,** `pnpm openapi:write`, `pnpm e2e`.
- [ ] **Step 7: Commit** `feat(tools): TOTP generator and verifier`.

---

### Task 10: Password strength

**Files:** `pnpm new-tool password-strength --category crypto`; `packages/core/src/password/strength.ts` (+ test), manifest, messages, pending list, `check-build.ts`, README (Known limits)

**Interfaces:**
- Produces: `analysePassword(input: { password: string }): Promise<{ score: number; guessesLog10: number; crackTimeSeconds: number; length: number; warning: string; suggestions: string[] }>`. `crackTimeSeconds` is the offline estimate at 10,000 guesses per second; `length` counts code points.
- Mode `analyse`: input `{ password ≤ 256 (secret widget) }`, `secret: true`, `ui.run: 'live'`. Alias `password-strength-analyser`.

- [ ] **Step 1: Write the failing test**

```ts
test('weak, strong and empty passwords', async () => {
  const weak = await analysePassword({ password: 'password' });
  expect(weak.score).toBe(0);
  expect(weak.warning).not.toBe('');
  expect(weak.suggestions.length).toBeGreaterThan(0);
  const strong = await analysePassword({ password: 'vK9#mQ2$xL7!pR4@zT6^' });
  expect(strong.score).toBe(4);
  expect(strong.guessesLog10).toBeGreaterThan(weak.guessesLog10);
  expect(strong.crackTimeSeconds).toBeGreaterThan(weak.crackTimeSeconds);
  expect(strong).toMatchObject({ warning: '', length: 20 });
  expect(await analysePassword({ password: '' })).toMatchObject({ score: 0, length: 0 });
  expect((await analysePassword({ password: '👋👋' })).length).toBe(2);
});
test('nothing in the result repeats the password', async () => {
  const result = await analysePassword({ password: 'Tr0ub4dour&3-unique' });
  expect(JSON.stringify(result)).not.toContain('Tr0ub4dour');
});
test('the longest allowed password finishes quickly', async () => {
  const started = performance.now();
  await analysePassword({ password: 'abcabcabc123'.repeat(21).slice(0, 256) });
  await analysePassword({ password: 'qwertyuiop'.repeat(26).slice(0, 256) });
  expect(performance.now() - started).toBeLessThan(2_000);
});
```

- [ ] **Step 2: Run; expect FAIL. Step 3: Implement** with `@zxcvbn-ts/core` and the common and English language packs, loaded by dynamic `import()` and set up once per worker. `crackTimeSeconds` and `guessesLog10` must be finite numbers (clamp to `Number.MAX_VALUE`).
- [ ] **Step 4: Manifest, messages, alias, pending list;** `LIBRARIES` marker; README Known limits: feedback text is English. Record the gzip size of the dictionary chunks. **If they total more than 1 MB gzip, stop and report** before committing; the owner decides whether to ship them.
- [ ] **Step 5: Run all checks,** `pnpm openapi:write`, `pnpm e2e` (the form test types into the secret field and asserts the URL, storage and DOM attributes are free of the value).
- [ ] **Step 6: Commit** `feat(tools): password strength analyser`.

---

### Task 11: Close-out

**Files:** `tests/e2e/specs/{secrets,aliases}.spec.ts`, `apps/server/src/test/{api,pool}.test.ts`, `packages/tools/src/{legacySlugs.test.ts,manifests.test.ts}`, `README.md`, `docs/security-model.md`, the roadmap

- [ ] **Step 1: Pending list.** `PENDING_LEGACY_SLUGS` no longer contains `hash-text`, `hmac-generator`, `bcrypt`, `rsa-key-pair-generator`, `encryption`, `otp-generator`, `bip39-generator`, `token-generator`, `password-strength-analyser`; the pinned count is 51; add the "took over" test for these nine beside the 2A one.
- [ ] **Step 2: A manifest test for the secret rule.** In `manifests.test.ts`: every mode of the `crypto` category whose input has a field named `password`, `passphrase`, `key`, `secret` or `mnemonic`, or whose output has `privateKey`, `token`, `secret` or `mnemonic`, is `secret: true`. Run; fix any manifest it catches.
- [ ] **Step 3: Secrets e2e.** Extend `secrets.spec.ts`: for `hash` (hmac key), `password-hash`, `encrypt`, `otp`, `bip39` (to-entropy) and `password-strength`, type a marker value, run the mode, and assert the marker is in neither the URL, storage, history nor any DOM attribute. With `SERVER_TOOLS=off` the request monitor records no request while any 2B tool runs.
- [ ] **Step 4: Server behaviour.** In the API tests: every 2B `secret` mode answers with `Cache-Control: no-store`; the log lines of a failing `password-hash` call contain neither the password nor the error message. In the pool tests: while two `password-hash` `hash` calls at cost 14 run, `GET /healthz` answers within 200 ms; a `verify` with a `$2b$31$` hash returns 422 `cost-too-high` in under 200 ms.
- [ ] **Step 5: German aliases.** `aliases.spec.ts`: `/de/bcrypt` and `/de/encryption` land on the German tool page in the right mode, at both base paths.
- [ ] **Step 6: Docs.** README tool table (eight rows) and old-to-new slug mapping; `docs/security-model.md` gains "Crypto tools": where each runs, where randomness comes from, that API and CLI calls hand secrets to the server or the shell history, the `TLY1` format, the legacy reader. Roadmap: 2B "done" with this plan's file name; the 2B "open decision" paragraph replaced by the decision (AES only).
- [ ] **Step 7: Full verification on the final tree:** `pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build && pnpm pins:check && pnpm licenses:check`, `pnpm openapi:write` with no diff, `pnpm e2e`. Report the gzip size of the form chunk, the `otp` UI chunk and each tool's worker chunks.
- [ ] **Step 8: Commit** `chore: close out milestone 2B`.
