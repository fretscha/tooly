# tooly Milestone 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A working, deployable skeleton of tooly: six reference tools usable through the web UI, an HTTP API and a CLI, all running the same tested TypeScript code, shipped as one non-root Docker image with CI.

**Architecture:** A pnpm monorepo. `packages/core` holds pure functions. `packages/tools` holds one manifest per tool, where each mode carries valibot input/output schemas and a `run(input, deps)` function. The web app (Astro + Svelte), the Hono server (generated API routes, OpenAPI) and the CLI are all thin layers over those manifests.

**Tech Stack:** Node ≥ 24, pnpm 11, TypeScript 7, valibot 1.5, Vitest 5 + fast-check 4, Astro 7 + Svelte 5 + Tailwind 4 + daisyUI 5, Paraglide 3, CodeMirror 6, fuse.js 7, Hono 4 + @hono/node-server 2, piscina 5, pino, rate-limiter-flexible, ipaddr.js 2, citty, tsdown, Playwright 1.65, ESLint 10 + Prettier 3.

**Spec:** `docs/superpowers/specs/2026-11-11-tooly-rewrite-design.md`

## Global Constraints

- **Clean-room, MIT.** Never open, copy or paraphrase it-tools source, tests or translations. Only its tool slugs may be reused.
- **Dependencies:** MIT-compatible licences only (MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, 0BSD, CC0-1.0, BlueOak-1.0.0, Unlicense). Prefer a maintained package over hand-written code. Before using any library API named here, check its current docs with context7; versions in this plan were current on 2026-11-12.
- **No runtime network from browser-side code.** No CDN, no third-party script, no `fetch` in `packages/core` or `apps/web/src/tools`. The only allowed call is the shared helper for `runsOn: 'server'` modes.
- **CSP:** `default-src 'self'`; `connect-src 'self'`; `img-src 'self' data: blob:`; no `unsafe-inline` and no `unsafe-eval` for scripts.
- **Core code is pure:** no DOM, no `Date.now()`, no `Math.random()`, no `crypto.getRandomValues()` outside `Deps`. Time and randomness come only from the injected `Deps`.
- **TDD:** write the failing test first, see it fail, then implement. Property-based tests (fast-check) for every encode/decode pair.
- **Errors:** throw `ToolError` with a stable `code` for bad user input; never a bare `Error`. Catch at boundaries, log with timestamp and context, never swallow.
- **Logs:** pino JSON with timestamps. Log tool, mode, status, duration and request id. **Never log request or response bodies, tokens or keys.**
- **Formatting:** Prettier, 120 characters. Comments explain why, not what.
- **API defaults:** `API_ENABLED=false`, body cap 1 MB (`1048576`), call timeout 5 s (`5000` ms), port `8080`.
- **Commits:** one per task at minimum, conventional-commit style. Task 1 makes the first commit on `main`; all later work happens on branch `milestone-1`.

## Deviations from the spec (decided while planning — please check)

| Spec says | Plan does | Why |
|---|---|---|
| Node 24 | `engines: >=24`; Docker uses Node 24 | Local machine has Node 26; both must work |
| `hono-openapi` builds the spec | A small `buildOpenApi(registry)` using `@valibot/to-json-schema` | Routes are generated from manifests, so one function is simpler than per-route decorators |
| "Relative URLs everywhere" for `BASE_PATH` | Build with placeholder base `/__TOOLY_BASE__`; the server replaces it at startup. Static hosts set `BASE_PATH` at build time | Astro emits absolute asset URLs; this is the reliable way to get a runtime base path |
| Server tools call `/api/tools/<slug>` | Web UI calls `POST /internal/tools/<tool>/<mode>` (no token, per-IP limit, gated by `SERVER_TOOLS`). `/api/v1` stays token-gated | The UI can't hold an API token |
| DNS lookup | Uses public resolvers `1.1.1.1,9.9.9.9` by default (`DNS_SERVERS`, or `system`) | The host's resolver would leak internal DNS names on a public instance |
| ESLint | typescript-eslint strict + eslint-plugin-svelte, not airbnb | airbnb's config doesn't support ESLint 10 flat config |
| i18n | Locales `en` (default) and `de` in M1 | A second locale proves switching works |

## Review Focus

Inputs the spec implies but that are easy to miss. Each has a test in the task named.

1. **Reverse proxy in front of the server.** Without care, every user shares one rate-limit bucket (the proxy's IP), or a client spoofs `X-Forwarded-For` to dodge limits. Expected: `TRUST_PROXY=0` ignores the header; `TRUST_PROXY=1` uses the right-most address. → Task 11.
2. **Malformed text in decoders.** Base64 with line breaks or missing padding, lone surrogates, a leading BOM, CRLF. Expected: whitespace and missing padding are accepted, anything else gives a `ToolError`, never a crash or silent garbage. → Task 3.
3. **Hostile YAML.** Alias bombs ("billion laughs"), duplicate keys, several documents in one input. Expected: a `ToolError` naming the problem within the time limit. → Task 6.
4. **Secrets leaking into shareable state.** A JWT signing key or token typed into the UI must not appear in the URL, in localStorage or in an API example. → Tasks 17 and 18.
5. **Browser storage missing or corrupt.** Private windows and blocked site data make localStorage throw; old data may be invalid JSON. Expected: the page still works, with favorites and settings simply empty. → Task 16.

## File Structure

```
package.json  pnpm-workspace.yaml  tsconfig.base.json  eslint.config.js  .prettierrc  vitest.config.ts
LICENSE  README.md  CONTRIBUTING.md  .gitignore  .editorconfig  .dockerignore
packages/core/src/
  errors.ts                       ToolError
  codec/{codec.ts,codec.test.ts}  text ↔ encoded text
  ids/{ids.ts,ids.test.ts}        generate + inspect IDs
  jwt/{jwt.ts,jwt.test.ts}        decode, verify, sign
  format/{format.ts,format.test.ts}  JSON ↔ YAML, validate
  filebase64/{filebase64.ts,filebase64.test.ts}
  dns/{dns.ts,dns.test.ts}        validation + result shaping (no network)
  index.ts
packages/tools/src/
  contract.ts   types, defineTool, defineMode, bytes()
  deps.ts       Deps, createDefaultDeps, createFixedDeps (tests)
  registry.ts   createRegistry, lookups, alias resolution
  node/dns.ts   createNodeDnsResolver  (subpath export @tooly/tools/node)
  tools/<slug>/tool.ts   codec, id, jwt, format, file-base64, dns-lookup
  index.ts      exports `registry` (all tools) and the contract
packages/cli/src/{main.ts,run.ts,args.ts,run.test.ts}
apps/server/src/
  config.ts  logger.ts  problem.ts  app.ts  main.ts
  api/{routes.ts,execute.ts,transport.ts,openapi.ts}
  middleware/{auth.ts,rateLimit.ts,clientIp.ts,securityHeaders.ts}
  netguard/{addresses.ts,lookup.ts}
  worker/{pool.ts,worker.ts}
  static/{assets.ts,aliases.ts}
  openapi.snapshot.json
  test/{fixtures/registry.ts, *.test.ts}
apps/web/
  astro.config.ts  messages/{en,de}.json  public/config.json
  src/layouts/Shell.astro
  src/pages/{index.astro,[tool].astro,[alias].astro}  (+ /de/ variants via i18n routing)
  src/lib/{config.ts,storage.ts,favorites.ts,search.ts,urlState.ts,serverCall.ts,theme.ts}
  src/components/{Search,ToolCard,ModeTabs,TextInput,OutputPane,CopyButton,ApiExample,FavoriteButton,ServerBadge}.svelte
  src/tools/<slug>/UI.svelte   (six)
tests/e2e/{playwright.config.ts,*.spec.ts}
scripts/{new-tool.ts,check-licenses.ts,write-openapi.ts}
docker/{Dockerfile,compose.yml}
.github/workflows/ci.yml
```

Workspace packages (`@tooly/core`, `@tooly/tools`, `@tooly/cli`, `@tooly/server`, `@tooly/web`) export their TypeScript source directly (`"exports": "./src/index.ts"`). Vite, Vitest and tsdown compile it; only the server and the CLI are bundled (tsdown) for running.

---

### Task 1: Workspace skeleton and tooling

**Files:** Create every root file listed above, plus empty `packages/core`, `packages/tools` with `package.json`, `tsconfig.json` and `src/index.ts`.

**Interfaces:**
- Produces root scripts: `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm e2e`. Later tasks add packages; they never add root scripts.

- [ ] **Step 1:** Create `pnpm-workspace.yaml` (`packages/*`, `apps/*`, `tests/*`), root `package.json` (`"private": true`, `"type": "module"`, `"engines": {"node": ">=24"}`, `"packageManager": "pnpm@11.25.0"`), `tsconfig.base.json` (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `moduleResolution: "bundler"`, target `ES2024`).
- [ ] **Step 2:** Add ESLint flat config (typescript-eslint `strictTypeChecked`), `.prettierrc` (`printWidth: 120`), and a Vitest root config with one project per package.
- [ ] **Step 3:** Add the network-ban lint rule: `no-restricted-globals` for `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, and `no-restricted-properties` for `navigator.sendBeacon`, applied to `packages/core/**` and `apps/web/src/tools/**`. Also ban `Math.random` and `Date.now` in `packages/core/**`.
- [ ] **Step 4:** Add `LICENSE` (MIT, holder "tooly contributors"), `README.md` (what it is, quick start), `CONTRIBUTING.md` (the clean-room rule in the first paragraph, TDD rule, how to run checks).
- [ ] **Step 5:** Write `packages/core/src/errors.ts` test-first.

```ts
// errors.test.ts
const e = new ToolError('invalid-base64', 'Input is not valid Base64', { field: 'text' });
expect(e).toBeInstanceOf(Error);
expect(e.code).toBe('invalid-base64');
expect(e.field).toBe('text');
expect(e.name).toBe('ToolError');
```

Signature: `class ToolError extends Error { constructor(code: string, message: string, options?: { field?: string; cause?: unknown }) }`.

- [ ] **Step 6:** Run `pnpm install && pnpm lint && pnpm format:check && pnpm typecheck && pnpm test`. Expected: all pass.
- [ ] **Step 7:** Verify the lint ban: temporarily add `fetch('x')` to `packages/core/src/index.ts`, run `pnpm lint`, expect a failure naming `fetch`; remove it.
- [ ] **Step 8:** Commit on `main` (include the spec and this plan): `chore: workspace skeleton`. Then `git switch -c milestone-1`.

---

### Task 2: Tool contract, deps and registry

**Files:** `packages/tools/src/{contract.ts,deps.ts,registry.ts,index.ts}` and `registry.test.ts`, `deps.test.ts`.

**Interfaces — Produces** (every later task uses these exact names):

```ts
// contract.ts
export type RunsOn = 'browser' | 'server';
export type Category = 'data-formats' | 'encode' | 'crypto' | 'ids' | 'network' | 'text' | 'time' | 'numbers' | 'web' | 'devops' | 'validate';
export interface BinarySpec { input?: string; output?: { field: string; mimeField: string } }  // names of Uint8Array fields
export interface ModeDef<I = unknown, O = unknown> {
  id: string;                       // kebab-case, unique within the tool
  title: string;
  input: v.GenericSchema<unknown, I>;
  output: v.GenericSchema<unknown, O>;
  run(input: I, deps: Deps): O | Promise<O>;
  example: unknown;                 // raw input that passes `input`; used by docs, API tab and contract tests
  runsOn: RunsOn;
  api?: boolean;                    // default true
  heavy?: boolean;                  // run in the worker pool on the server
  secret?: boolean;                 // output is secret: no-store, never in URL/localStorage
  binary?: BinarySpec;
  urlFields?: string[];             // input fields that may be mirrored into the page URL
  persistFields?: string[];         // input fields that may be saved in localStorage
}
export interface Alias { slug: string; mode: string; params?: Record<string, string> }
export interface ToolDef { slug: string; name: string; description: string; category: Category; keywords: string[]; aliases: Alias[]; modes: ModeDef[] }
export function defineMode<I, O>(def: ModeDef<I, O>): ModeDef<I, O>;
export function defineTool(def: ToolDef): ToolDef;
export function bytes(): v.GenericSchema<Uint8Array, Uint8Array>;   // the only schema allowed for binary fields

// deps.ts
export type DnsRecordType = 'A' | 'AAAA' | 'CNAME' | 'MX' | 'NS' | 'TXT' | 'SOA' | 'CAA' | 'SRV' | 'PTR';
export interface DnsResolver { resolve(name: string, type: DnsRecordType): Promise<string[]> }
export interface Deps { now(): Date; randomBytes(length: number): Uint8Array; dns?: DnsResolver }
export function createDefaultDeps(extra?: Partial<Deps>): Deps;                       // real clock, globalThis.crypto
export function createFixedDeps(options?: { now?: Date; seed?: number; dns?: DnsResolver }): Deps;  // deterministic, for tests

// registry.ts
export interface Registry {
  tools: readonly ToolDef[];
  getTool(slug: string): ToolDef | undefined;
  getMode(toolSlug: string, modeId: string): { tool: ToolDef; mode: ModeDef } | undefined;
  resolveAlias(slug: string): { tool: ToolDef; mode: ModeDef; params: Record<string, string> } | undefined;
  apiModes(): Array<{ tool: ToolDef; mode: ModeDef }>;   // modes with api !== false
}
export function createRegistry(tools: ToolDef[]): Registry;

// contract.ts — URL parameters, alias params and CLI flags all arrive as strings
export function coerceInput(mode: ModeDef, raw: Record<string, string>): Record<string, unknown>;
// converts each value by the field's schema type: number, boolean ('true'/'false'), comma-separated array; strings and unknown keys pass through unchanged
```

- [ ] **Step 1: Failing tests** in `registry.test.ts`, using two small fixture tools:

```ts
expect(reg.getMode('a', 'm1')?.mode.id).toBe('m1');
expect(reg.resolveAlias('old-a')).toMatchObject({ tool: { slug: 'a' }, mode: { id: 'm1' }, params: { x: '1' } });
expect(reg.apiModes().map((m) => m.mode.id)).not.toContain('no-api');
expect(() => createRegistry([toolA, toolA])).toThrow(/duplicate tool slug "a"/);
expect(() => createRegistry([aliasEqualsToolSlug])).toThrow(/alias "a" collides/);
expect(() => createRegistry([aliasToMissingMode])).toThrow(/unknown mode/);
expect(() => createRegistry([badSlug])).toThrow(/kebab-case/);
expect(() => createRegistry([exampleFailsSchema])).toThrow(/example .* does not match input schema/);
expect(() => createRegistry([urlFieldOnSecretMode])).toThrow(/secret mode .* must not declare urlFields/);
// fixture mode input: { n: number, on: boolean, tags: string[], s: string }
expect(coerceInput(mode, { n: '2', on: 'true', tags: 'a,b', s: '7' })).toEqual({ n: 2, on: true, tags: ['a', 'b'], s: '7' });
expect(coerceInput(mode, { n: 'x' })).toEqual({ n: 'x' });   // left for the schema to reject with a field error
```

`deps.test.ts`: `createFixedDeps({ seed: 1 }).randomBytes(8)` equals itself on a second fresh instance with the same seed and differs for seed 2; `now()` returns the given date.

- [ ] **Step 2:** Run `pnpm test --project tools`. Expected: FAIL (modules missing).
- [ ] **Step 3:** Implement the three files. `createRegistry` validates everything in the tests at construction time, so a bad manifest fails the build and never reaches users.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(tools): tool contract, deps and registry`.

---

### Tasks 3–8: reference tools

These six tasks depend only on Tasks 1–2 and can run in parallel. Each one creates a core module, its tests, and a manifest at `packages/tools/src/tools/<slug>/tool.ts`, then adds the tool to the `registry` export in `packages/tools/src/index.ts`. Each ends with `pnpm test && pnpm typecheck && pnpm lint` passing and one commit `feat(<slug>): …`.

Every manifest test asserts: `v.parse(mode.input, mode.example)` succeeds and `v.parse(mode.output, await mode.run(parsed, createFixedDeps()))` succeeds.

### Task 3: Codec (`codec`)

**Core signatures** (`packages/core/src/codec/codec.ts`):

```ts
export type CodecId = 'base64' | 'base64url' | 'url' | 'html-entities' | 'binary' | 'unicode-escape';
export function encodeText(codec: CodecId, text: string): string;
export function decodeText(codec: CodecId, text: string): string;   // throws ToolError
```

All codecs go through UTF-8 bytes (`TextEncoder` / `TextDecoder` with `fatal: true`). Use `Uint8Array.prototype.toBase64` / `fromBase64` for Base64 and the `he` package for HTML entities.

**Manifest:** category `encode`; modes `encode` and `decode`, both with input `{ codec: CodecId, text: string (max 1_000_000 chars) }`, output `{ text: string }`, `runsOn: 'browser'`, `urlFields: ['codec']`, `persistFields: ['codec']`.
Aliases: `base64-string-converter`→`encode` `{codec:'base64'}`, `url-encoder`→`{codec:'url'}`, `html-entities`→`{codec:'html-entities'}`, `text-to-binary`→`{codec:'binary'}`, `text-to-unicode`→`{codec:'unicode-escape'}`.

- [ ] **Step 1: Failing tests**

```ts
expect(encodeText('base64', 'héllo 👋')).toBe('aMOpbGxvIPCfkYs=');
expect(encodeText('base64url', '>>>???')).toBe('Pj4-Pz8_');             // no padding
expect(encodeText('url', "a b!'()*&=")).toBe('a%20b%21%27%28%29%2A%26%3D');   // RFC 3986, stricter than encodeURIComponent
expect(encodeText('binary', 'é')).toBe('11000011 10101001');
expect(encodeText('unicode-escape', 'a👋')).toBe('\\u0061\\ud83d\\udc4b');
expect(encodeText('html-entities', '<a href="x">&</a>')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
// Review Focus 2
expect(decodeText('base64', 'aMOp\r\nbGxv')).toBe('héllo');              // line breaks ignored
expect(decodeText('base64', 'aGk')).toBe('hi');                           // missing padding accepted
expect(() => decodeText('base64', 'a$b')).toThrow(expect.objectContaining({ code: 'invalid-base64' }));
expect(() => decodeText('base64', '/w==')).toThrow(expect.objectContaining({ code: 'invalid-utf8' }));   // byte 0xFF
expect(() => decodeText('url', '%E0%A4%A')).toThrow(expect.objectContaining({ code: 'invalid-url-encoding' }));
expect(() => decodeText('binary', '1010 2')).toThrow(expect.objectContaining({ code: 'invalid-binary' }));
expect(encodeText('base64', '')).toBe('');
expect(encodeText('base64', '﻿a')).toBe('77u/YQ==');                 // BOM preserved, not stripped
expect(() => encodeText('base64', '\ud800')).toThrow(expect.objectContaining({ code: 'invalid-unicode' }));   // lone surrogate
// property: every codec round-trips any well-formed string
fc.assert(fc.property(fc.constantFrom(...codecs), fc.string({ unit: 'grapheme' }), (c, s) => decodeText(c, encodeText(c, s)) === s));
```

- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement. **Step 4:** Run, expect PASS. **Step 5:** Write the manifest and its test; add to registry. **Step 6:** Commit.

### Task 4: ID generator (`id`)

**Core signatures** (`ids/ids.ts`), using `uuid`, `ulid`, `nanoid`:

```ts
export type IdKind = 'uuid-v1' | 'uuid-v4' | 'uuid-v5' | 'uuid-v6' | 'uuid-v7' | 'ulid' | 'nanoid';
export interface IdSource { now(): Date; randomBytes(length: number): Uint8Array }
export function generateIds(options: { kind: IdKind; count: number; namespace?: string; name?: string }, source: IdSource): string[];
export function inspectId(id: string): { kind: 'uuid' | 'ulid' | 'unknown'; version?: number; timestamp?: string };   // ISO 8601
```

**Manifest:** category `ids`; mode `generate` (input `{ kind, count: integer 1..1000 default 1, namespace?: uuid, name?: string }`, output `{ ids: string[] }`, `urlFields: ['kind','count']`, `persistFields: ['kind','count']`); mode `inspect` (input `{ id: string }`, output as above). Aliases: `uuid-generator`→`generate {kind:'uuid-v4'}`, `ulid-generator`→`generate {kind:'ulid'}`.

- [ ] **Step 1: Failing tests**

```ts
const src = () => createFixedDeps({ now: new Date('2026-01-02T03:04:05.678Z'), seed: 7 });
expect(generateIds({ kind: 'uuid-v4', count: 3 }, src())).toEqual(generateIds({ kind: 'uuid-v4', count: 3 }, src()));   // deterministic
expect(new Set(generateIds({ kind: 'uuid-v7', count: 1000 }, src())).size).toBe(1000);
for (const kind of allKinds) expect(generateIds({ kind, count: 2, namespace: NS, name: 'x' }, src())).toHaveLength(2);
expect(generateIds({ kind: 'uuid-v5', count: 1, namespace: '6ba7b810-9dad-11d1-80b4-00c04fd430c8', name: 'example.com' }, src()))
  .toEqual(['cfbff0d1-9375-5685-968c-48ce8b15ae17']);
expect(() => generateIds({ kind: 'uuid-v5', count: 1 }, src())).toThrow(expect.objectContaining({ code: 'missing-namespace' }));
expect(inspectId(generateIds({ kind: 'uuid-v7', count: 1 }, src())[0]!)).toEqual({ kind: 'uuid', version: 7, timestamp: '2026-01-02T03:04:05.678Z' });
expect(inspectId(generateIds({ kind: 'ulid', count: 1 }, src())[0]!)).toMatchObject({ kind: 'ulid', timestamp: '2026-01-02T03:04:05.678Z' });
expect(inspectId('nope')).toEqual({ kind: 'unknown' });
```

- [ ] **Steps 2–6** as in Task 3.

### Task 5: JWT (`jwt`)

**Core signatures** (`jwt/jwt.ts`), using `jose`:

```ts
export function decodeJwt(token: string): { header: Record<string, unknown>; payload: Record<string, unknown>; signature: string };
export function verifyJwt(input: { token: string; key: string; now: Date }): Promise<{ signatureValid: boolean; expired: boolean; notYetValid: boolean; reason?: string }>;
export function signJwt(input: { payload: Record<string, unknown>; key: string; alg: JwtAlg; header?: Record<string, unknown> }): Promise<{ token: string }>;
export type JwtAlg = 'HS256' | 'HS384' | 'HS512' | 'RS256' | 'RS384' | 'RS512' | 'ES256' | 'ES384' | 'PS256' | 'EdDSA';
```

`key` is a shared secret for HS*, a PEM (SPKI public key for verify, PKCS#8 private key for sign) or a JWK JSON string otherwise.

**Manifest:** category `crypto`; modes `decode` (input `{ token }`), `verify` (input `{ token, key }`; `now` comes from `deps.now()`), `sign` (`secret: true`). **No `urlFields` and no `persistFields` on any JWT mode** (Review Focus 4). Alias: `jwt-parser`→`decode`.

- [ ] **Step 1: Failing tests**

```ts
const { token } = await signJwt({ payload: { sub: '1', exp: 1_800_000_000 }, key: 'secret', alg: 'HS256' });
expect(decodeJwt(token).payload).toEqual({ sub: '1', exp: 1_800_000_000 });
expect(await verifyJwt({ token, key: 'secret', now: new Date(1_700_000_000_000) })).toMatchObject({ signatureValid: true, expired: false });
expect(await verifyJwt({ token, key: 'secret', now: new Date(1_900_000_000_000) })).toMatchObject({ signatureValid: true, expired: true });
expect(await verifyJwt({ token, key: 'wrong', now })).toMatchObject({ signatureValid: false });
// security
const none = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiIxIn0.';
expect(await verifyJwt({ token: none, key: 'secret', now })).toMatchObject({ signatureValid: false, reason: expect.stringMatching(/alg/) });
// algorithm confusion: an RS256 public key PEM must not verify a token HMAC-signed with that PEM text
expect(await verifyJwt({ token: hsSignedWithPublicPem, key: rsaPublicPem, now })).toMatchObject({ signatureValid: false });
expect(() => decodeJwt('a.b')).toThrow(expect.objectContaining({ code: 'invalid-jwt' }));
expect(() => decodeJwt('!!.!!.!!')).toThrow(expect.objectContaining({ code: 'invalid-jwt' }));
```

Plus one sign→verify round trip each for RS256, ES256 and EdDSA with keys generated in the test.

- [ ] **Steps 2–6** as in Task 3.

### Task 6: Format Studio (`format`), JSON ↔ YAML only

**Core signatures** (`format/format.ts`), using `lossless-json` and `yaml`:

```ts
export type FormatId = 'json' | 'yaml';
export function convertFormat(input: { from: FormatId; to: FormatId; text: string; indent: number }): string;   // throws ToolError 'invalid-json' | 'invalid-yaml'
export function validateFormat(format: FormatId, text: string): { valid: boolean; errors: Array<{ message: string; line?: number; column?: number }> };
```

Integers outside the safe range become `bigint` in both parsers (`parseNumberAndBigInt` in lossless-json, `intAsBigInt: true` in yaml), so they survive both directions. JSON output with `indent: 0` is minified. YAML parsing sets `maxAliasCount: 100`, `uniqueKeys: true`, and rejects multi-document input.

**Manifest:** category `data-formats`; mode `convert` (input `{ from, to, text (max 1_000_000 chars), indent: integer 0..8 default 2 }`, output `{ text }`, `heavy: true`, `urlFields: ['from','to','indent']`, `persistFields: ['indent']`); mode `validate` (input `{ format, text }`). Aliases: `json-to-yaml-converter`→`convert {from:'json',to:'yaml'}`, `yaml-to-json-converter`→`{from:'yaml',to:'json'}`, `json-minify`→`{from:'json',to:'json',indent:'0'}`, `json-viewer`→`{from:'json',to:'json'}`, `yaml-viewer`→`{from:'yaml',to:'yaml'}`.

- [ ] **Step 1: Failing tests**

```ts
expect(convertFormat({ from: 'json', to: 'yaml', text: '{"id":9223372036854775808}', indent: 2 })).toBe('id: 9223372036854775808\n');
expect(convertFormat({ from: 'yaml', to: 'json', text: 'id: 9223372036854775808', indent: 0 })).toBe('{"id":9223372036854775808}');
expect(convertFormat({ from: 'json', to: 'json', text: '{ "a" : [1, 2] }', indent: 0 })).toBe('{"a":[1,2]}');
expect(convertFormat({ from: 'yaml', to: 'json', text: 'a: &x 1\nb: *x', indent: 0 })).toBe('{"a":1,"b":1}');   // anchors
expect(convertFormat({ from: 'yaml', to: 'json', text: 'a: no', indent: 0 })).toBe('{"a":"no"}');                 // YAML 1.2: not a boolean
expect(() => convertFormat({ from: 'json', to: 'yaml', text: '{a:1}', indent: 2 })).toThrow(expect.objectContaining({ code: 'invalid-json' }));
// Review Focus 3
expect(() => convertFormat({ from: 'yaml', to: 'json', text: BILLION_LAUGHS, indent: 0 })).toThrow(expect.objectContaining({ code: 'invalid-yaml' }));
expect(() => convertFormat({ from: 'yaml', to: 'json', text: 'a: 1\na: 2', indent: 0 })).toThrow(/duplicate/i);
expect(() => convertFormat({ from: 'yaml', to: 'json', text: 'a: 1\n---\nb: 2', indent: 0 })).toThrow(/multiple documents/i);
expect(validateFormat('json', '{\n  "a": \n}')).toMatchObject({ valid: false, errors: [{ line: 3 }] });
expect(validateFormat('yaml', 'a: 1')).toEqual({ valid: true, errors: [] });
// property: JSON → YAML → JSON preserves any JSON value (fc.jsonValue), compared after minifying
```

- [ ] **Steps 2–6** as in Task 3.

### Task 7: File ↔ Base64 (`file-base64`)

**Core signatures** (`filebase64/filebase64.ts`):

```ts
export function encodeFile(input: { data: Uint8Array; mime?: string; dataUri: boolean }): string;
export function decodeFile(text: string): { data: Uint8Array; mime: string };   // accepts plain Base64 or a data: URI; mime defaults to 'application/octet-stream'
```

**Manifest:** category `encode`; mode `encode` (input `{ data: bytes(), mime?: string, dataUri: boolean default false }`, output `{ text }`, `binary: { input: 'data' }`); mode `decode` (input `{ text }`, output `{ data: bytes(), mime: string }`, `binary: { output: { field: 'data', mimeField: 'mime' } }`). Examples use a 4-byte `Uint8Array`. Alias: `base64-file-converter`→`encode`.

- [ ] **Step 1: Failing tests**

```ts
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
expect(encodeFile({ data: png, dataUri: false })).toBe('iVBORw==');
expect(encodeFile({ data: png, mime: 'image/png', dataUri: true })).toBe('data:image/png;base64,iVBORw==');
expect(decodeFile('data:image/png;base64,iVBORw==')).toEqual({ data: png, mime: 'image/png' });
expect(decodeFile('iVBORw==').mime).toBe('application/octet-stream');
expect(() => decodeFile('data:image/png,notbase64')).toThrow(expect.objectContaining({ code: 'unsupported-data-uri' }));
expect(() => encodeFile({ data: png, mime: 'image/png\r\nx', dataUri: true })).toThrow(expect.objectContaining({ code: 'invalid-mime' }));
expect(encodeFile({ data: new Uint8Array(0), dataUri: false })).toBe('');
// property: decodeFile(encodeFile({data, dataUri})) returns the same bytes for any fc.uint8Array
```

- [ ] **Steps 2–6** as in Task 3.

### Task 8: DNS lookup (`dns-lookup`), server-side

**Files:** `packages/core/src/dns/dns.ts`, `packages/tools/src/node/dns.ts`, the manifest, tests.

**Signatures:**

```ts
// core/dns/dns.ts — no network
export function normalizeDnsName(name: string): string;   // lower-case, strip one trailing dot, IDN → punycode (node:url domainToASCII equivalent via the `tr46` package); throws ToolError 'invalid-hostname'
export function lookupDns(input: { name: string; types: DnsRecordType[] }, resolver: DnsResolver): Promise<{ name: string; results: Array<{ type: DnsRecordType; records: string[]; error?: 'not-found' | 'timeout' | 'failed' }> }>;

// tools/node/dns.ts
export function createNodeDnsResolver(options: { servers: string[] | 'system'; timeoutMs: number }): DnsResolver;   // node:dns/promises Resolver
```

`lookupDns` queries all types in parallel; one failing type sets that entry's `error` and never fails the whole call. The resolver throws errors carrying Node's `code`; `ENOTFOUND`/`ENODATA` map to `not-found`, `ETIMEOUT` to `timeout`, anything else to `failed`.

**Manifest:** category `network`; mode `lookup`, `runsOn: 'server'`, input `{ name: string (1..253), types: DnsRecordType[] (1..10, default ['A','AAAA']) }`, `urlFields: ['name','types']`. `run` throws `ToolError('dns-unavailable')` when `deps.dns` is missing.

- [ ] **Step 1: Failing tests** with a fake resolver:

```ts
expect(normalizeDnsName('Example.COM.')).toBe('example.com');
expect(normalizeDnsName('bücher.de')).toBe('xn--bcher-kva.de');
for (const bad of ['', 'a..b', '-a.com', 'a b.com', 'x'.repeat(64) + '.com', 'http://a.com']) expect(() => normalizeDnsName(bad)).toThrow(expect.objectContaining({ code: 'invalid-hostname' }));
const r = await lookupDns({ name: 'example.com', types: ['A', 'MX', 'TXT'] }, fake({ A: ['93.184.216.34'], MX: enotfound, TXT: etimeout }));
expect(r.results).toEqual([
  { type: 'A', records: ['93.184.216.34'] },
  { type: 'MX', records: [], error: 'not-found' },
  { type: 'TXT', records: [], error: 'timeout' },
]);
```

`node/dns.test.ts`: `createNodeDnsResolver({ servers: ['127.0.0.1:1'], timeoutMs: 200 }).resolve('example.com', 'A')` rejects within 1 s.

- [ ] **Steps 2–6** as in Task 3.

---

### Task 9: Server shell — config, logging, problems, security headers

**Files:** `apps/server/src/{config.ts,logger.ts,problem.ts,app.ts,main.ts}`, `middleware/securityHeaders.ts`, tests in `apps/server/src/test/`.

**Interfaces — Produces:**

```ts
// config.ts
export interface Config {
  port: number;                 // PORT, 8080
  basePath: string;             // BASE_PATH, '' or '/x' (leading slash, no trailing slash)
  apiEnabled: boolean;          // API_ENABLED, false
  apiAuth: 'token' | 'none';    // API_AUTH, 'token'  ('none' = a proxy handles auth)
  apiTokenHashes: string[];     // API_TOKENS, comma-separated SHA-256 hex digests of the tokens
  serverTools: boolean;         // SERVER_TOOLS, false
  toolsDisabled: string[];      // TOOLS_DISABLED; if TOOLS_ENABLED is set, every tool not listed is disabled
  customLinks: Array<{ label: string; url: string }>;   // CUSTOM_LINKS, JSON
  defaultLocale: 'en' | 'de';   // DEFAULT_LOCALE, 'en'
  maxBodyBytes: number;         // MAX_BODY_BYTES, 1048576
  callTimeoutMs: number;        // CALL_TIMEOUT_MS, 5000
  rateLimitPerMinute: number;   // RATE_LIMIT_PER_MIN, 60
  trustProxy: number;           // TRUST_PROXY, 0 (number of trusted proxy hops)
  dnsServers: string[] | 'system';   // DNS_SERVERS, ['1.1.1.1','9.9.9.9']
  webRoot: string;              // WEB_ROOT, path to the built web app
  logLevel: string;             // LOG_LEVEL, 'info'
}
export function loadConfig(env: Record<string, string | undefined>, knownTools: string[]): Config;   // throws ConfigError listing every bad variable

// problem.ts
export type ProblemCode = 'validation' | 'tool-error' | 'unauthorized' | 'rate-limited' | 'payload-too-large' | 'timeout' | 'not-found' | 'disabled' | 'unsupported-media-type' | 'internal';
export function problem(c: Context, status: number, code: ProblemCode, detail: string, extra?: Record<string, unknown>): Response;
// body: { type: `urn:tooly:problem:${code}`, title, status, detail, ...extra }, content-type application/problem+json

// app.ts
export interface AppDeps { config: Config; registry: Registry; deps: Deps; pool: WorkerPool; logger: Logger }
export function createApp(d: AppDeps): Hono;   // WorkerPool comes from Task 10; use a stub type until then
```

**Routing rule for Tasks 9–14:** every route is mounted under `config.basePath` (`{base}/api/v1/...`, `{base}/internal/tools/...`, `{base}/config.json`). The one exception is `GET /healthz`, which always sits at the root so orchestrator probes don't depend on the base path. Tests in Tasks 10–13 use `basePath: ''`.

- [ ] **Step 1: Failing tests**

```ts
expect(loadConfig({}, tools)).toMatchObject({ port: 8080, apiEnabled: false, serverTools: false, maxBodyBytes: 1048576, callTimeoutMs: 5000, trustProxy: 0 });
expect(loadConfig({ BASE_PATH: 'tools/' }, tools).basePath).toBe('/tools');
expect(() => loadConfig({ API_ENABLED: 'true' }, tools)).toThrow(/API_TOKENS/);            // token auth with no tokens must not start
expect(() => loadConfig({ API_TOKENS: 'not-a-hash', API_ENABLED: 'true' }, tools)).toThrow(/SHA-256/);
expect(() => loadConfig({ TOOLS_DISABLED: 'nope' }, tools)).toThrow(/unknown tool "nope"/);
expect(loadConfig({ TOOLS_ENABLED: 'codec' }, ['codec', 'jwt']).toolsDisabled).toEqual(['jwt']);
expect(() => loadConfig({ CUSTOM_LINKS: '[{"label":"x","url":"javascript:alert(1)"}]' }, tools)).toThrow(/http/);
// app
const res = await app.request('/healthz');           expect(res.status).toBe(200);
const h = (await app.request('/healthz')).headers;
expect(h.get('x-content-type-options')).toBe('nosniff');
expect(h.get('referrer-policy')).toBe('no-referrer');
expect(h.get('content-security-policy')).toContain("frame-ancestors 'none'");
expect((await app.request('/api/v1/unknown/x', { method: 'POST' })).headers.get('content-type')).toContain('application/problem+json');
// an unexpected throw inside a route returns 500 problem 'internal' whose body does not contain the error message
```

- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement. `main.ts` loads config, builds real deps (`createDefaultDeps({ dns: createNodeDnsResolver(...) })`), starts `@hono/node-server`, logs one startup line (config with token hashes redacted), and shuts down cleanly on SIGTERM. A `ConfigError` prints every problem and exits with code 1.
- [ ] **Step 4:** Run, expect PASS. **Step 5:** Commit: `feat(server): config, logging, problem responses, security headers`.

---

### Task 10: Generated API routes, execution and worker pool

**Files:** `apps/server/src/api/{routes.ts,execute.ts,transport.ts}`, `worker/{pool.ts,worker.ts}`, `test/fixtures/registry.ts`, tests.

**Interfaces:**
- Consumes: `Registry`, `ModeDef`, `Deps`, `Config`, `problem`.
- Produces:

```ts
// worker/pool.ts
export interface WorkerPool { run(toolSlug: string, modeId: string, input: unknown, signal: AbortSignal): Promise<unknown>; close(): Promise<void> }
export function createWorkerPool(options: { registryModule: string; maxThreads?: number }): WorkerPool;   // piscina; aborting the signal terminates the thread

// api/execute.ts
export function executeMode(target: { tool: ToolDef; mode: ModeDef }, rawInput: unknown, ctx: { deps: Deps; pool: WorkerPool; timeoutMs: number }): Promise<unknown>;
// parses input (ValidationError), runs heavy modes in the pool and others inline, races against the timeout (TimeoutError), parses the output schema (a mismatch is an internal error)

// api/transport.ts
export function readInput(c: Context, mode: ModeDef): Promise<unknown>;       // JSON; or octet-stream / multipart for modes with binary.input (other fields from query string / form fields)
export function writeOutput(c: Context, mode: ModeDef, output: unknown): Response;   // JSON; or raw bytes with the mime field as content-type; adds Cache-Control: no-store when mode.secret

// api/routes.ts
export function mountToolRoutes(app: Hono, prefix: string, targets: Array<{ tool: ToolDef; mode: ModeDef }>, d: AppDeps): void;   // POST {prefix}/:tool/:mode
```

Status mapping: validation → 400 with `errors: [{ field, message }]`; `ToolError` → 422 with `code` and `field`; timeout → 503 `timeout`; unknown tool or mode → 404; wrong content type → 415.

The fixture registry has modes: `echo` (returns input), `spin` (`heavy: true`, busy-loops forever), `boom` (throws a plain `Error('SENTINEL-INTERNAL')`), `bad-output` (returns a value that fails its output schema), `secret-gen` (`secret: true`).

- [ ] **Step 1: Failing tests** (`api.test.ts`, app built with the fixture registry plus the real one, `createFixedDeps`):

```ts
const post = (path: string, body: unknown) => app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
expect(await (await post('/api/v1/codec/encode', { codec: 'base64', text: 'hi' })).json()).toEqual({ text: 'aGk=' });
const bad = await post('/api/v1/codec/encode', { codec: 'rot13', text: 'hi' });
expect(bad.status).toBe(400);
expect((await bad.json()).errors[0].field).toBe('codec');
expect((await post('/api/v1/codec/decode', { codec: 'base64', text: 'a$b' })).status).toBe(422);
expect((await post('/api/v1/nope/x', {})).status).toBe(404);
expect((await app.request('/api/v1/codec/encode', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x' })).status).toBe(415);
// binary in
const enc = await app.request('/api/v1/file-base64/encode?dataUri=false', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) });
expect(await enc.json()).toEqual({ text: 'iVBORw==' });
// binary out
const dec = await post('/api/v1/file-base64/decode', { text: 'data:image/png;base64,iVBORw==' });
expect(dec.headers.get('content-type')).toBe('image/png');
expect(new Uint8Array(await dec.arrayBuffer())).toEqual(new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
expect(dec.headers.get('x-content-type-options')).toBe('nosniff');
expect(dec.headers.get('content-disposition')).toMatch(/^attachment/);      // decoded bytes must never render in the app's origin
// secrets and failures
expect((await post('/api/v1/fixture/secret-gen', {})).headers.get('cache-control')).toBe('no-store');
const boom = await post('/api/v1/fixture/boom', {});
expect(boom.status).toBe(500);
expect(await boom.text()).not.toContain('SENTINEL-INTERNAL');
expect((await post('/api/v1/fixture/bad-output', {})).status).toBe(500);
// worker pool: the heavy call times out and the server stays responsive meanwhile
const spinning = post('/api/v1/fixture/spin', {});
expect((await post('/api/v1/fixture/echo', { a: 1 })).status).toBe(200);
expect((await spinning).status).toBe(503);
// logging: no payloads
await post('/api/v1/codec/encode', { codec: 'base64', text: 'SENTINEL-PAYLOAD' });
expect(capturedLogs).not.toContain('SENTINEL-PAYLOAD');
expect(capturedLogs).toContain('"tool":"codec"');
```

**Contract test** (`contract.test.ts`), generated from the real registry — for every `apiModes()` entry whose mode is not `runsOn: 'server'`: posting `mode.example` returns 200, and the response equals `await mode.run(v.parse(mode.input, mode.example), createFixedDeps())` (bytes compared as bytes). For every mode with a string field named `text`: the example with `text: ''` returns 200 or 422, never 500.

- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement. For these tests, mount `/api/v1` unconditionally; Task 11 adds the gates. **Step 4:** Run, expect PASS (the timeout test uses `callTimeoutMs: 300`). **Step 5:** Commit: `feat(server): generated tool API with worker pool`.

---

### Task 11: Auth, rate limiting, body cap and gating

**Files:** `apps/server/src/middleware/{auth.ts,rateLimit.ts,clientIp.ts}`, modify `app.ts`, tests.

**Interfaces — Produces:**

```ts
export function clientIp(c: Context, trustProxy: number): string;   // socket address when trustProxy = 0; else the trustProxy-th address from the right of X-Forwarded-For
export function tokenAuth(hashes: string[]): MiddlewareHandler;      // Authorization: Bearer <token>; SHA-256 then crypto.timingSafeEqual against every hash
export function rateLimit(options: { perMinute: number; key(c: Context): string }): MiddlewareHandler;   // rate-limiter-flexible RateLimiterMemory; sets Retry-After
```

Route layout in `createApp`:

| Route | Enabled when | Modes | Auth | Rate-limit key |
|---|---|---|---|---|
| `POST /api/v1/:tool/:mode` | `apiEnabled` | `apiModes()`; `runsOn: 'server'` ones only if `serverTools` | bearer token unless `apiAuth: 'none'` | token hash, else IP |
| `POST /internal/tools/:tool/:mode` | `serverTools` | only `runsOn: 'server'` modes | none; requires `content-type: application/json` | IP |

Order: client IP → rate limit → auth → body cap (Hono `bodyLimit`) → route. Disabled tools return 404 `disabled` on both routes. When a route group is off, it returns 404 `disabled`.

- [ ] **Step 1: Failing tests**

```ts
// gating
expect((await post(appWith({}), '/api/v1/codec/encode', ok)).status).toBe(404);                       // API off by default
expect((await post(appWith({ apiEnabled: true, tokens: [T] }), '/api/v1/codec/encode', ok)).status).toBe(401);
expect((await post(app, '/api/v1/codec/encode', ok, { authorization: `Bearer ${T}` })).status).toBe(200);
expect((await post(app, '/api/v1/codec/encode', ok, { authorization: 'Bearer wrong' })).status).toBe(401);
expect((await post(app, '/api/v1/codec/encode', ok, { authorization: `Basic ${T}` })).status).toBe(401);
expect((await post(appWith({ apiEnabled: true, apiAuth: 'none' }), '/api/v1/codec/encode', ok)).status).toBe(200);
expect((await post(appWith({ apiEnabled: true, tokens: [T], toolsDisabled: ['codec'] }), '/api/v1/codec/encode', ok, auth)).status).toBe(404);
// server tools
expect((await post(appWith({ apiEnabled: true, tokens: [T] }), '/api/v1/dns-lookup/lookup', dns, auth)).status).toBe(404);   // SERVER_TOOLS off
expect((await post(appWith({ serverTools: true }), '/internal/tools/dns-lookup/lookup', dns)).status).toBe(200);            // fake resolver in deps
expect((await post(appWith({ serverTools: true }), '/internal/tools/codec/encode', ok)).status).toBe(404);                  // browser modes never served here
// form posts (CSRF shape) are refused on the token-less route
expect((await appS.request('/internal/tools/dns-lookup/lookup', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' })).status).toBe(415);
// body cap
expect((await post(app, '/api/v1/codec/encode', { codec: 'base64', text: 'x'.repeat(1_100_000) }, auth)).status).toBe(413);
// rate limit: perMinute 3 → the 4th call gets 429 with Retry-After
// Review Focus 1
expect(clientIp(ctx({ socket: '10.0.0.1', xff: '6.6.6.6' }), 0)).toBe('10.0.0.1');                    // header ignored when no proxy is trusted
expect(clientIp(ctx({ socket: '10.0.0.1', xff: '6.6.6.6, 203.0.113.9' }), 1)).toBe('203.0.113.9');     // right-most; the left value is client-controlled
expect(clientIp(ctx({ socket: '10.0.0.1', xff: undefined }), 1)).toBe('10.0.0.1');
// two clients behind one trusted proxy get separate buckets; one client rotating the left-most XFF value does not get a fresh bucket
```

- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement. **Step 4:** Run, expect PASS; re-run Task 10's tests with `apiEnabled: true, apiAuth: 'none'` in their app setup. **Step 5:** Commit: `feat(server): token auth, rate limits, body cap, route gating`.

---

### Task 12: netguard (SSRF guard)

No Milestone 1 tool dials a user-supplied host (DNS lookup only talks to the configured resolvers). The spec still puts netguard in the skeleton so the TLS and HTTP tools of later milestones start from a tested guard.

**Files:** `apps/server/src/netguard/{addresses.ts,lookup.ts}`, tests.

**Interfaces — Produces:**

```ts
export function isPublicAddress(ip: string): boolean;
export class BlockedAddressError extends Error { readonly address: string }
export type ResolveAll = (hostname: string) => Promise<string[]>;
export function createGuardedLookup(resolveAll: ResolveAll): net.LookupFunction;
// For the `lookup` option of net/tls/undici. Resolves once, fails with BlockedAddressError if ANY address is non-public,
// and hands back only vetted addresses, so the connection cannot be re-resolved to something else (DNS rebinding).
```

Use `ipaddr.js`: an address is public only if its `range()` is `unicast`. IPv4-mapped, NAT64 (`64:ff9b::/96`), 6to4 and Teredo addresses are unwrapped and the embedded IPv4 address is checked too.

- [ ] **Step 1: Failing tests**

```ts
for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255',
  '192.0.0.1', '198.18.0.1', '::1', '::', 'fe80::1', 'fc00::1', 'fd12::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '64:ff9b::a00:1', '2002:7f00:1::', 'not-an-ip'])
  expect(isPublicAddress(ip), ip).toBe(false);
for (const ip of ['93.184.216.34', '1.1.1.1', '2606:4700:4700::1111']) expect(isPublicAddress(ip), ip).toBe(true);
// lookup
await expect(lookup(guard(async () => ['93.184.216.34']), 'example.com')).resolves.toMatchObject({ address: '93.184.216.34' });
await expect(lookup(guard(async () => ['93.184.216.34', '127.0.0.1']), 'mixed.test')).rejects.toBeInstanceOf(BlockedAddressError);   // any private answer blocks
await expect(lookup(guard(async () => []), 'empty.test')).rejects.toThrow();
// IP literals as hostnames are checked too
await expect(lookup(guard(async (h) => [h]), '169.254.169.254')).rejects.toBeInstanceOf(BlockedAddressError);
// integration: net.connect({ host: 'rebind.test', port, lookup: guard(async () => ['127.0.0.1']) }) to a local listener emits BlockedAddressError and the listener sees no connection
```

- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement. **Step 4:** Run, expect PASS. **Step 5:** Commit: `feat(server): netguard SSRF guard`.

---

### Task 13: OpenAPI document and API docs page

**Files:** `apps/server/src/api/openapi.ts`, `scripts/write-openapi.ts`, `apps/server/openapi.snapshot.json`, modify `app.ts`, tests.

**Interfaces — Produces:**

```ts
export function buildOpenApi(registry: Registry, options: { includeServerModes: boolean; version: string }): OpenAPIObject;   // OpenAPI 3.1
```

One operation per API mode: `operationId` `<tool>_<mode>`, tag = tool name, request schema from `@valibot/to-json-schema` with `mode.example` as the example, 200 response from the output schema, shared `Problem` responses for 400/401/413/422/429/503, `bearerAuth` security scheme. `bytes()` fields become `{ type: 'string', format: 'binary' }` and the operation's content type becomes `application/octet-stream`.

Routes (only when `apiEnabled`; no token needed): `GET /api/v1/openapi.json`, `GET /api/docs`. The docs page loads Scalar's standalone bundle from this server (`/api/docs/scalar.js`, read from `node_modules/@scalar/api-reference`), never from a CDN. This route alone gets `style-src 'self' 'unsafe-inline'`. If Scalar needs `unsafe-eval` or any remote request, stop and report rather than loosening the policy.

- [ ] **Step 1: Failing tests**

```ts
const doc = buildOpenApi(registry, { includeServerModes: true, version: '0.1.0' });
expect(doc.openapi).toBe('3.1.0');
expect(doc.paths['/api/v1/codec/encode'].post.operationId).toBe('codec_encode');
expect(doc.paths['/api/v1/file-base64/encode'].post.requestBody.content).toHaveProperty('application/octet-stream');
expect(Object.keys(buildOpenApi(registry, { includeServerModes: false, version: 'x' }).paths)).not.toContain('/api/v1/dns-lookup/lookup');
expect(Object.keys(doc.paths)).toHaveLength(registry.apiModes().length);
// every example validates against its own generated schema (ajv)
// snapshot: buildOpenApi(...) deep-equals openapi.snapshot.json — the message on failure says "run pnpm openapi:write and commit"
// docs page HTML contains no "http://" or "https://" URL other than same-origin paths
expect((await app.request('/api/docs')).headers.get('content-security-policy')).not.toContain('unsafe-eval');
```

- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement; add script `pnpm openapi:write`. **Step 4:** Run it, then the tests; expect PASS. **Step 5:** Commit: `feat(server): OpenAPI document and self-hosted API docs`.

---

### Task 14: Static serving, BASE_PATH, config.json and alias redirects

**Files:** `apps/server/src/static/{assets.ts,aliases.ts}`, modify `app.ts`, tests with a fixture web root.

**Interfaces — Produces:**

```ts
export const BASE_PLACEHOLDER = '/__TOOLY_BASE__';
export function loadAssets(webRoot: string, basePath: string): Promise<Map<string, { body: Uint8Array; contentType: string; etag: string; immutable: boolean }>>;
// reads the build once at startup; in .html, .js, .css, .json and .webmanifest files replaces BASE_PLACEHOLDER with basePath; nothing is written to disk
export function publicConfig(config: Config): { basePath: string; serverTools: boolean; apiEnabled: boolean; toolsDisabled: string[]; customLinks: Config['customLinks']; defaultLocale: string };
```

Behaviour, all under `basePath`:
- `GET {base}/config.json` → `publicConfig` with `Cache-Control: no-store`.
- Alias slugs → `308` to `{base}/<tool>?mode=<mode>&<params>` (before static lookup).
- Files under `_astro/` are served `immutable, max-age=31536000`; HTML `no-cache`; all with ETag and correct MIME type (use the `mime-types` package).
- `GET {base}` (no trailing slash) → `308 {base}/`. Requests outside `basePath` → 404. Unknown paths → the built `404.html` with status 404.
- `GET {base}/` redirects to `{base}/de/` only when `defaultLocale` is `de` and the request has no `tooly_locale` cookie.

- [ ] **Step 1: Failing tests**

```ts
// fixture index.html contains <script src="/__TOOLY_BASE__/_astro/a.js">
expect(await text(appAt('/tools'), '/tools/')).toContain('src="/tools/_astro/a.js"');
expect(await text(appAt(''), '/')).toContain('src="/_astro/a.js"');
expect((await appAt('/tools').request('/')).status).toBe(404);
expect((await appAt('/tools').request('/tools')).headers.get('location')).toBe('/tools/');
const r = await appAt('/tools').request('/tools/json-to-yaml-converter');
expect(r.status).toBe(308);
expect(r.headers.get('location')).toBe('/tools/format?mode=convert&from=json&to=yaml');
expect((await app.request('/_astro/a.js')).headers.get('cache-control')).toContain('immutable');
expect((await app.request('/_astro/a.js')).headers.get('content-type')).toContain('javascript');
expect((await app.request('/../../etc/passwd')).status).toBe(404);
expect((await app.request('/%2e%2e/%2e%2e/etc/passwd')).status).toBe(404);
expect(await json(app, '/config.json')).toEqual({ basePath: '', serverTools: false, apiEnabled: false, toolsDisabled: [], customLinks: [], defaultLocale: 'en' });
expect(JSON.stringify(await json(appWithTokens, '/config.json'))).not.toContain(TOKEN_HASH);
expect((await app.request('/nope')).status).toBe(404);
```

- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement. **Step 4:** Run, expect PASS. **Step 5:** Commit: `feat(server): static serving with runtime base path and alias redirects`.

---

### Task 15: CLI

**Files:** `packages/cli/src/{main.ts,run.ts,args.ts}`, `run.test.ts`, `package.json` (`"bin": { "tooly": "./dist/main.js" }`, built with tsdown).

**Interfaces — Produces:**

```ts
export interface CliIo { stdin: () => Promise<Uint8Array>; stdout: (chunk: string | Uint8Array) => void; stderr: (text: string) => void; readFile: (path: string) => Promise<Uint8Array>; writeFile: (path: string, data: Uint8Array) => Promise<void> }
export function runCli(argv: string[], ctx: { registry: Registry; deps: Deps; io: CliIo }): Promise<number>;   // exit code
```

Commands (parsed with citty):
- `tooly list [--json]` — tools and modes.
- `tooly <tool> <mode> --help` — flags generated from the input schema (name, type, default, allowed values).
- `tooly <tool> <mode> [--<field> <value>]… [--json '<object>'] [--out <path>] [--json-output]`
  - `--<field> -` reads that field from stdin; `--<field> @path` reads it from a file (raw bytes for `bytes()` fields, UTF-8 text otherwise).
  - Array fields take comma-separated values. Legacy alias slugs work as `<tool>` and supply their params.
  - Output: a lone `text` field prints raw with a trailing newline; a binary output goes to `--out` or stdout; anything else prints as JSON. `--json-output` always prints JSON (bytes as Base64).
- Exit codes: `0` ok, `2` usage or validation error, `3` `ToolError`, `1` anything else. Errors go to stderr as `error [<code>]: <message>`.

`main.ts` wires real deps, including `createNodeDnsResolver` from `DNS_SERVERS`.

- [ ] **Step 1: Failing tests** (in-process, `createFixedDeps`, in-memory `CliIo`):

```ts
expect(await run(['codec', 'encode', '--codec', 'base64', '--text', 'hi'])).toEqual({ code: 0, out: 'aGk=\n' });
expect(await run(['codec', 'encode', '--codec', 'base64', '--text', '-'], { stdin: 'hi' })).toEqual({ code: 0, out: 'aGk=\n' });
expect(await run(['url-encoder', '--text', 'a b'])).toEqual({ code: 0, out: 'a%20b\n' });                 // alias with params
expect(await run(['file-base64', 'encode', '--data', '@/x.png'], { files: { '/x.png': PNG } })).toEqual({ code: 0, out: 'iVBORw==\n' });
const d = await run(['file-base64', 'decode', '--text', 'iVBORw==', '--out', '/y.bin']);
expect(d.files['/y.bin']).toEqual(PNG);
expect((await run(['codec', 'encode', '--codec', 'rot13', '--text', 'x'])).code).toBe(2);
expect(await run(['codec', 'decode', '--codec', 'base64', '--text', 'a$b'])).toMatchObject({ code: 3, err: expect.stringContaining('[invalid-base64]') });
expect((await run(['nope', 'x'])).code).toBe(2);
expect((await run(['codec', 'encode', '--help'])).out).toMatch(/--codec .*base64url/s);
expect(JSON.parse((await run(['list', '--json'])).out).map((t) => t.slug)).toContain('dns-lookup');
// contract: for every apiModes() entry, `--json <example> --json-output` equals mode.run(example) serialised the same way
```

- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement. **Step 4:** Run, expect PASS; then `pnpm --filter @tooly/cli build && node packages/cli/dist/main.js id generate --kind uuid-v7` prints one UUID. **Step 5:** Commit: `feat(cli): tooly command generated from tool schemas`.

---

### Task 16: Web shell

**Files:** `apps/web/` — `astro.config.ts`, `messages/{en,de}.json`, `public/config.json`, `src/layouts/Shell.astro`, `src/pages/{index,[tool],[alias],404}.astro`, `src/lib/{config,storage,favorites,search,theme}.ts`, `src/components/{Search,ToolCard,FavoriteButton,ServerBadge}.svelte`, unit tests for `lib/`.

**Interfaces — Produces** (used by Task 17):

```ts
// lib/storage.ts — the only code that touches localStorage
export function readStored<T>(key: string, schema: v.GenericSchema<unknown, T>, fallback: T): T;   // never throws; bad or missing data → fallback
export function writeStored(key: string, value: unknown): boolean;                                   // false when storage is unavailable
// lib/config.ts
export function loadPublicConfig(): Promise<PublicConfig>;   // fetches `${BASE}/config.json`; falls back to defaults if it fails
export const BASE: string;                                    // import.meta.env.BASE_URL without trailing slash
// lib/favorites.ts
export const favorites: { readonly slugs: string[]; toggle(slug: string): void; has(slug: string): boolean };   // Svelte 5 runes store, key 'tooly:favorites'
// lib/search.ts
export function createSearch(tools: SearchEntry[]): (query: string) => SearchEntry[];   // fuse.js over name, description, keywords, mode titles, alias slugs
```

Decisions:
- **Astro:** `output: 'static'`, `build.format: 'file'`, `build.inlineStylesheets: 'never'`, `base: process.env.BASE_PATH ?? '/__TOOLY_BASE__'`, Svelte integration, Tailwind 4 via its Vite plugin, daisyUI themes `light` and `dark`.
- **CSP:** enable Astro's built-in CSP (hash-based `<meta>` policy) with the directives from Global Constraints. The server adds `frame-ancestors` (Task 9), which a meta tag cannot carry.
- **Pages:** `/` (search box, favorites, tools by category); `/<slug>` for each tool (title, description, mount point for the tool UI, favorite button, "runs on server" badge for server modes); one page per alias slug with `<meta http-equiv="refresh">` and a canonical link, for static hosts with no server redirect.
- **i18n:** Paraglide with URL-prefix routing: `en` at `/`, `de` at `/de/`. All shell strings come from the message files. Tool names and descriptions use the manifest text unless a `tool.<slug>.name` / `.description` message exists. The language switcher sets the `tooly_locale` cookie.
- **Theme:** follows the system by default; the toggle stores `tooly:theme`. To avoid a flash without an inline script, the theme script is an external blocking `<script src>` in `<head>`.
- **Runtime config:** tools in `toolsDisabled` are hidden from lists and search, and their page shows "This tool is disabled on this server". Server-mode tools are hidden when `serverTools` is false. `customLinks` render in the sidebar with `rel="noopener noreferrer"`.
- **Settings export/import:** a settings dialog downloads all `tooly:*` keys as JSON and restores them from a file, validated with a schema.

- [ ] **Step 1: Failing unit tests** (`lib/*.test.ts`, jsdom):

```ts
// Review Focus 5
localStorage.setItem('tooly:favorites', '{not json');
expect(readStored('tooly:favorites', v.array(v.string()), [])).toEqual([]);
localStorage.setItem('tooly:favorites', '{"a":1}');                                   // valid JSON, wrong shape
expect(readStored('tooly:favorites', v.array(v.string()), [])).toEqual([]);
vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('denied', 'SecurityError'); });
expect(readStored('tooly:favorites', v.array(v.string()), [])).toEqual([]);
vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
expect(writeStored('k', 1)).toBe(false);
// search
const search = createSearch(entriesFromRegistry);
expect(search('json')[0]?.slug).toBe('format');
expect(search('uuid').map((e) => e.slug)).toContain('id');
expect(search('base64-string-converter')[0]?.slug).toBe('codec');                     // legacy slug finds the new tool
expect(search('')).toEqual([]);
// config: a failed fetch resolves to defaults instead of rejecting
```

- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement the libs, then the layout, pages and components.
- [ ] **Step 4:** Run the unit tests (PASS), then `pnpm --filter @tooly/web build`. Expected: `dist/` holds `index.html`, one `.html` per tool and per alias, and `grep -R "https\?://" dist --include=*.html` shows no external script, style, font or image URL.
- [ ] **Step 5:** Commit: `feat(web): shell with search, favorites, theme, i18n and runtime config`.

---

### Task 17: Tool UI kit and the six tool UIs

**Files:** `apps/web/src/lib/{urlState.ts,serverCall.ts,runMode.ts}`, `src/components/{ModeTabs,TextInput,OutputPane,CopyButton,ApiExample,FileDrop}.svelte`, `src/tools/<slug>/UI.svelte` × 6, `src/tools/index.ts` (slug → component), tests.

**Interfaces — Produces:**

```ts
// lib/runMode.ts
export function runMode(tool: ToolDef, mode: ModeDef, rawInput: unknown): Promise<{ ok: true; output: unknown } | { ok: false; code: string; message: string; field?: string }>;
// browser modes: validate + mode.run locally with createDefaultDeps(); server modes: serverCall. Never throws.
// lib/serverCall.ts — the only file in apps/web allowed to use fetch for tool calls
export function serverCall(toolSlug: string, modeId: string, input: unknown): Promise<unknown>;   // POST `${BASE}/internal/tools/...`
// lib/urlState.ts
export function readUrlState(mode: ModeDef, params: URLSearchParams): Record<string, string>;      // only keys in mode.urlFields
export function writeUrlState(mode: ModeDef, input: Record<string, unknown>): void;                // history.replaceState; only mode.urlFields
export function apiExample(tool: ToolDef, mode: ModeDef, origin: string): string;                  // curl command built from mode.example, never from live input
```

Decisions:
- Each `UI.svelte` receives `{ tool, initialMode, initialParams }`, holds its input in runes state, calls `runMode` on change (debounced 150 ms), and shows errors inline next to the field named by `field`.
- `OutputPane` is a read-only CodeMirror 6 editor with a toolbar that stays visible (copy, download, wrap toggle). Long and wide output scrolls inside the pane; the page never scrolls sideways.
- State isolation: each tool keeps state under `tooly:tool:<slug>` and reads only its own `urlFields`. Only `persistFields` are stored. Modes with `secret: true` or no declared fields store nothing.
- `ApiExample` renders as a collapsed "Use via API" section, hidden when `apiEnabled` is false or the mode has `api: false`.
- Tool UIs: Codec (codec select, encode/decode tabs, swap button), ID (kind, count, list output, inspect tab), JWT (decode with coloured header/payload/signature, verify, sign; key fields are `type="password"` with a reveal toggle and `autocomplete="off"`), Format (two panes, from/to selects, indent, validation messages with line numbers), File↔Base64 (`FileDrop`, data-URI toggle, download for decode), DNS (name, record-type checkboxes, results table, server badge).

- [ ] **Step 1: Failing unit tests**

```ts
// Review Focus 4
const jwtSign = registry.getMode('jwt', 'sign')!.mode;
writeUrlState(jwtSign, { key: 'TOPSECRET', payload: { a: 1 }, alg: 'HS256' });
expect(location.search).not.toContain('TOPSECRET');
expect(location.search).toBe('');
expect(apiExample(jwtTool, jwtSign, 'https://x.test')).not.toContain('TOPSECRET');
for (const { mode } of registry.apiModes()) if (mode.secret) expect(mode.urlFields ?? []).toEqual([]);
// url state
const conv = registry.getMode('format', 'convert')!.mode;
writeUrlState(conv, { from: 'json', to: 'yaml', indent: 2, text: 'BIG' });
expect(location.search).toBe('?from=json&to=yaml&indent=2');                 // text is not a urlField
expect(readUrlState(conv, new URLSearchParams('from=yaml&evil=1'))).toEqual({ from: 'yaml' });
// runMode
expect(await runMode(codecTool, encodeMode, { codec: 'base64', text: 'hi' })).toEqual({ ok: true, output: { text: 'aGk=' } });
expect(await runMode(codecTool, decodeMode, { codec: 'base64', text: 'a$b' })).toMatchObject({ ok: false, code: 'invalid-base64' });
const fetchSpy = vi.spyOn(globalThis, 'fetch');
await runMode(codecTool, encodeMode, { codec: 'base64', text: 'hi' });
expect(fetchSpy).not.toHaveBeenCalled();                                     // browser modes never touch the network
// component tests (@testing-library/svelte): typing "hi" in Codec shows "aGk="; an invalid Base64 input shows the error text and keeps the last good output hidden
```

- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement libs, components, then the six UIs. **Step 4:** Run tests (PASS) and `pnpm --filter @tooly/web build`. **Step 5:** Commit: `feat(web): tool UI kit and six reference tool UIs`.

---

### Task 18: End-to-end tests

**Files:** `tests/e2e/{playwright.config.ts,global-setup.ts}`, `specs/{smoke,csp,network,aliases,basepath,secrets,i18n}.spec.ts`.

Setup: `pnpm build` once; start two servers from the built bundle — project `root` (`PORT=4310`, `SERVER_TOOLS=true`, `API_ENABLED=true`, `API_AUTH=none`) and project `subpath` (`PORT=4311`, `BASE_PATH=/tools`, everything else default). A third static project serves `apps/web/dist` rebuilt with `BASE_PATH=/` through a plain file server, to prove the no-server deployment.

- [ ] **Step 1: Write the specs**
  - **smoke** (generated from the registry): every tool page loads; for every browser mode the example input produces non-empty output; no console errors.
  - **csp:** a `securitypolicyviolation` listener and console capture record zero violations across every tool page, in both `root` and `subpath`.
  - **network:** while using every browser-side tool, the only requests are same-origin `GET`s; zero `POST`s and zero requests to other origins. With `SERVER_TOOLS` off (`subpath`), the DNS tool is absent from the home page and search.
  - **aliases:** each of the Milestone 1 legacy slugs lands on the right tool with the right mode preselected (`/json-to-yaml-converter` → Format with from=json, to=yaml), in `root`, `subpath` and the static project.
  - **basepath:** under `/tools`, home, search, a tool page, favorites and a hard reload of a tool page all work; no request goes to a path outside `/tools`.
  - **secrets** (Review Focus 4): type a key and payload in JWT sign; `page.url()` has no query string, no `localStorage` value contains the key, and after reload the key field is empty.
  - **favorites:** star Codec on its tool page, reload, it is still starred and listed on the home page (the most-reported it-tools bug).
  - **unicode:** Codec round-trips `héllo 👋 日本語`; Format converts `{"id":9223372036854775808}` to YAML with the number intact.
  - **layout:** at 375 px width with a 200 kB single-line output, the copy button is visible and `document.documentElement.scrollWidth <= innerWidth`.
  - **i18n:** `/de/` shows German shell text, the switcher returns to English, and tool pages exist under `/de/`.
  - **dns:** in `root`, looking up `example.com` shows a results table (resolver stubbed through `DNS_SERVERS` pointing at a local test DNS server started in global setup).
  - **api:** `POST /api/v1/codec/encode` on `root` returns `aGk=`; `/api/docs` renders with no CSP violation and no external request.
- [ ] **Step 2:** Run `pnpm e2e`. Expected: PASS in all three projects. Fix the app, not the tests, for any failure.
- [ ] **Step 3:** Commit: `test(e2e): smoke, CSP, network isolation, base path, aliases, secrets`.

---

### Task 19: `new-tool` generator and contributor docs

**Files:** `scripts/new-tool.ts`, `scripts/new-tool.test.ts`, `docs/{adding-a-tool.md,security-model.md,configuration.md,api.md}`, `.github/ISSUE_TEMPLATE/{tool-proposal.yml,bug.yml}`, `.github/pull_request_template.md`, `CODEOWNERS`.

**Interface:** `pnpm new-tool <slug> --category <category> [--server]` creates `packages/core/src/<slug>/{<slug>.ts,<slug>.test.ts}`, `packages/tools/src/tools/<slug>/tool.ts`, `apps/web/src/tools/<slug>/UI.svelte`, and registers the tool in `packages/tools/src/index.ts` and `apps/web/src/tools/index.ts`. The generated test fails on purpose ("replace me"), so nobody can merge an untested tool.

- [ ] **Step 1: Failing test:** run the generator into a temp copy of the workspace layout; assert the six paths exist, both index files contain the slug, a second run with the same slug exits non-zero with "already exists", and `Bad_Slug` is rejected.
- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement. **Step 4:** Run, expect PASS. Then run it for real with slug `tmp-check`, confirm `pnpm typecheck` passes and `pnpm test` fails only on the "replace me" test, and delete the generated files.
- [ ] **Step 5:** Write the docs: adding a tool (contract fields, the TDD loop, when a mode may be `api: false`, `secret`, `urlFields` rules), security model (what runs where, what the API sends to the server, CSP, netguard), configuration (every env variable from Task 9 with defaults; reverse-proxy and auth-proxy examples; how to hash an API token: `printf %s "$TOKEN" | shasum -a 256`), API usage. The PR template has a checkbox: "I did not copy code, tests or text from it-tools".
- [ ] **Step 6:** Commit: `feat: new-tool generator and contributor docs`.

---

### Task 20: Docker image

**Files:** `docker/Dockerfile`, `docker/compose.yml`, `.dockerignore`, `apps/server/tsdown.config.ts`.

Decisions:
- Stage 1 `node:24-bookworm-slim`: `pnpm install --frozen-lockfile`, `pnpm build` (web with the placeholder base; server and worker bundled by tsdown into `apps/server/dist/{main.js,worker.js}`), then `pnpm --filter @tooly/server deploy --prod /out`.
- Stage 2 `gcr.io/distroless/nodejs24-debian12:nonroot`: copy `/out` and the web build, `ENV WEB_ROOT=/app/web PORT=8080 NODE_ENV=production`, `EXPOSE 8080`, `USER nonroot`, `CMD ["dist/main.js"]`. Pin both base images by digest.
- `HEALTHCHECK` is left out (distroless has no shell); the compose file and docs use the orchestrator's HTTP check on `/healthz`.
- `compose.yml` runs with `read_only: true`, `cap_drop: [ALL]`, `security_opt: [no-new-privileges:true]`.

- [ ] **Step 1:** Write the files. **Step 2:** Build: `docker build -f docker/Dockerfile -t tooly:dev .`
- [ ] **Step 3: Verify**

```bash
docker run -d --name tooly-t --read-only --cap-drop ALL --user 12345:12345 -e BASE_PATH=/tools -e SERVER_TOOLS=true -p 8080:8080 tooly:dev
curl -fsS localhost:8080/healthz                                   # 200
curl -fsS localhost:8080/tools/ | grep -c '__TOOLY_BASE__'         # 0
curl -s -o /dev/null -w '%{http_code}' localhost:8080/tools/uuid-generator   # 308
curl -fsS -X POST localhost:8080/tools/internal/tools/dns-lookup/lookup -H 'content-type: application/json' -d '{"name":"example.com"}'   # JSON with A records
docker inspect tooly-t --format '{{.Config.User}}'                 # nonroot
docker rm -f tooly-t
```

Expected: every line matches its comment. The arbitrary UID (`12345`) proves OpenShift-style rootless running. Note that API and internal routes sit under `BASE_PATH` too.

- [ ] **Step 4:** Commit: `feat(docker): distroless non-root image`.

---

### Task 21: CI

**Files:** `.github/workflows/ci.yml`, `scripts/check-licenses.ts`, `scripts/check-licenses.test.ts`, `.github/dependabot.yml`.

Jobs (all on `pull_request` and pushes to `main`; actions pinned by commit SHA; top-level `permissions: contents: read`):

| Job | Runs |
|---|---|
| `check` | `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm test` on Node 24 and 26 |
| `licenses` | `pnpm licenses:check` — `scripts/check-licenses.ts` reads `pnpm licenses list --json --prod` and fails on any licence outside the allowlist in Global Constraints, printing package and licence |
| `audit` | `pnpm audit --prod --audit-level high` |
| `openapi` | `pnpm openapi:write && git diff --exit-code apps/server/openapi.snapshot.json`; on PRs also `oasdiff breaking` between the base branch's snapshot and the PR's, failing on breaking changes |
| `e2e` | `pnpm build`, `pnpm exec playwright install --with-deps chromium`, `pnpm e2e`; uploads the Playwright report on failure |
| `image` | builds the Docker image for `linux/amd64`, runs Task 20's verification commands, then Trivy (fail on HIGH or CRITICAL with a fix available) |

Multi-arch publishing (`amd64`, `arm64`) to GHCR belongs to the release workflow in Milestone 4. (`arm/v7` was dropped on 2026-12-25: the distroless base has no 32-bit arm image.)

- [ ] **Step 1: Failing test** for the licence script: given fixture JSON with one `GPL-3.0` package it returns exit code 1 and names the package; with only allowlisted licences it returns 0; an `MIT OR GPL-3.0` expression passes; a missing licence fails.
- [ ] **Step 2:** Run, expect FAIL. **Step 3:** Implement the script and write the workflow. **Step 4:** Run `pnpm licenses:check`, `pnpm audit --prod --audit-level high` and `pnpm openapi:write && git diff --exit-code` locally. Expected: all pass. If a dependency fails the licence check, replace it and note the swap in the commit message.
- [ ] **Step 5:** Validate the workflow file with `actionlint`. **Step 6:** Commit: `ci: checks, licences, audit, OpenAPI diff, e2e, image scan`.

---

## Done means

- `pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build && pnpm e2e` passes from a clean clone.
- The Docker verification in Task 20 passes.
- All six tools work in the UI, through `POST /api/v1/<tool>/<mode>` and through `tooly <tool> <mode>`, with identical results (contract tests in Tasks 10 and 15).
- No it-tools code, tests or text is in the repository.
