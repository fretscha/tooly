# Design: clean-room rewrite of it-tools (working name "tooly")

> **Before implementation starts:** the user switches the model with `/model`. They asked for "Fable 5.2"; the latest known ID is `claude-fable-5-1`, so check which models are listed.

## Context
it-tools (CorentinTh/it-tools; Vue 3, Naive UI; 88 tools; GPL-3.0) has stalled:
- **Merges and triage stopped.** Only 4 maintainer commits since Dec 2024. 369 PRs are open, about 174 of them new-tool proposals. 287 of 495 open issues were never triaged.
- **Forks have taken over.** The "Is this project dead?" issue (#1635) points users to forks.

The user wants a new **open-source, MIT, clean-room** project with **full functional parity**. It runs tools **in the browser by default, with opt-in server tools**. It should also fix what the issue tracker shows is broken, and fix why contributions stalled.

## Decisions made by the user
- **Where code runs:** hybrid. Browser by default; server tools are opt-in and labelled.
- **Audience:** an open-source project. Others self-host it and contribute.
- **Scope:** parity with all 88 tools. This design merges some of them; every old capability and slug is kept (see Restructure).
- **Licence:** MIT, clean-room. No it-tools source, tests or translations are copied. We may reuse its tool list and the npm libraries it depends on (licence-checked).

## What the issue tracker tells us → design rules
| Pain (issues) | Rule in the rewrite |
|---|---|
| ascii-text-drawer fonts fail to load from a CDN at runtime (7 issues, top bug) | **Every asset is bundled.** CSP `connect-src 'self'` enforces it. |
| Big integers lose precision in JSON tools (#1615, #1653, #1838) | One shared **lossless JSON parser** (`lossless-json`) for all format tools |
| UTF-8, astral characters and `\u` escapes in base64, binary, unicode and url tools (#909, #1081, #1597) | **Byte-correct codec layer** (TextEncoder) shared by all encoders, with property-based round-trip tests over the full Unicode range |
| Long or wide output overflows and hides the copy button (#841, #1203, #1907); mobile layout | Shared output component: virtualised CodeMirror, fixed toolbar, wraps as needed |
| No sub-path or reverse-proxy support (#1062, #823 → about 25 reactions) | **Relative URLs everywhere**, plus a runtime `BASE_PATH` handled by the Hono server |
| Rootless, OpenShift and CVE problems with Docker (#714, #1134, #1466) | Distroless `nonroot` image on port 8080 with a read-only root filesystem, multi-arch (amd64 and arm64; armv7 dropped on 2026-12-25 because distroless publishes no 32-bit arm Node image), Trivy run in CI |
| Favorites broken (8 issues); persisting settings (#602) | Favorites and per-tool settings stored in localStorage (opt-in), with export/import of settings |
| State that can't be shared (#1537, #1773); state leaking between tools (#1502) | **Each tool's state lives in the URL** (opt-in per field; secrets are never put in the URL); state is isolated per tool |
| Chinese and other translations (about 19 issues) | **i18n from day one** (Paraglide), community translation through Weblate (this replaces my earlier "English only" call) |
| Can't hide or add tools, custom links (#1538, #1448) | Runtime `config.json` / env: `TOOLS_DISABLED`, `TOOLS_ENABLED`, `SERVER_TOOLS`, `CUSTOM_LINKS`, `DEFAULT_LOCALE` |
| Requests for an API / CLI / headless use (#1188, #1729, #1732) | **Every tool gets an API where it makes sense**, plus a CLI, generated from the same schemas |
| Requests for auth on self-hosted installs (#1522) | No built-in auth. A documented setup behind a proxy that handles auth (oauth2-proxy / Authelia), with sub-path support |
| PR backlog stalled the project | Strict tool contract, `pnpm new-tool`, CI that rejects tools without tests, CODEOWNERS per category, a "tool proposal" issue template before PRs |

## Architecture: TypeScript end to end, one schema per tool mode → UI + API + CLI
```
┌──────────────── one image: distroless nodejs nonroot ─────────────────┐
│ packages/core   pure TS services (no DOM), test-first; npm @tooly/core│
│ packages/tools  manifests: tool → modes{ input/output valibot schema, │
│                 run(), runsOn: browser|server, api: true|false }      │
│ apps/web        Astro static + Svelte 5 islands + Tailwind/daisyUI    │
│                 browser modes execute locally — never call the API    │
│ apps/server     Hono (Node 24)                                        │
│   GET  /*                     static web/ at BASE_PATH, /config.json  │
│   POST /api/v1/<tool>/<mode>  generated from manifests (all api:true) │
│   GET  /api/v1/openapi.json + /api/docs (Scalar)                      │
│   middleware: bearer token → rate limit → body cap → validate → run   │
│   server-only modes (DNS, TLS, headers) use netguard (SSRF guard)     │
│ packages/cli    `tooly <tool> <mode>` runs core offline (same schemas)│
└───────────────────────────────────────────────────────────────────────┘
```
**User decision:** a TypeScript server (Hono) replaces Go, so the browser, the API and the CLI all run the same tested code.

**Tool contract:**
- `tool.ts` is the manifest: slug, category, keywords, `aliases[]` (old slugs) and `modes[]`.
- **Each mode** has:
  - `input` and `output` valibot schemas
  - `run(input, deps)`, which calls `packages/core`
  - `runsOn`
  - `api` (default `true`)
  - `binary` (for file/bytes I/O)
- **The schemas drive:**
  - UI form validation
  - the API route and request validation
  - the OpenAPI spec
  - CLI flags and `--help`
  - pipeline type-checking (the pipelines extension)
- **Dependencies are injected** into `run` (clock, RNG, resolver, fetch), so tests are deterministic. The core is written test-first with Vitest plus fast-check.

### API for every tool
- **Route:** `POST /api/v1/<tool>/<mode>`, with a JSON body that matches the input schema. Binary modes accept `multipart/form-data` or `application/octet-stream` and return the bytes with the right MIME type.
- **Errors:** RFC 9457 problem+json. Validation errors name the field that failed.
- **Versioning:** the `v1` prefix. Schema changes that break callers need a new mode version, and CI diffs the generated OpenAPI spec to catch them.
- **No API:** modes that need a device or browser UI have `api: false`: camera recorder, device info, keycode info, stopwatch, rich-text editor, benchmark builder, emoji picker (search could be exposed later).
- **Generated material:** API docs at `/api/docs` and example calls (curl/httpie) on every tool page ("Use via API" tab).
- **Security:**
  - `API_ENABLED=false` by default; tokens come from `API_TOKENS` (hashed, compared in constant time) or are left to a proxy that handles auth
  - per-token and per-IP rate limits, 1 MB default body cap (configurable), 5 s timeout per call
  - **request and response bodies are never logged**; only tool, mode, status and duration are recorded
  - secret-generating modes (keys, tokens, passwords) send `Cache-Control: no-store`
  - the docs say plainly that API calls send data to the server, unlike the browser UI
- **Isolation:** CPU-heavy modes (bcrypt/argon2 with high cost settings, RSA key generation, large-input diff) run in a `worker_threads` pool with a time limit, so one call can't block the server.

## Restructure: from 88 separate tools to about 45 tools with modes
These are workbenches: one tool with several modes, where it-tools had many near-duplicate tools.
- **Old slugs keep working.** Each old slug is an alias that redirects to `/<tool>?mode=…`. For example, `/json-to-yaml-converter` goes to `/format?from=json&to=yaml`.
- **Search indexes the aliases too**, which fixes "searching 'json' doesn't find the prettifier" (#1430).

| Category | New tool (modes) | Replaces (it-tools) | Additions from issues |
|---|---|---|---|
| **Data formats** | **Format Studio**: view, format, minify, convert and validate across JSON/YAML/TOML/XML/CSV | json-viewer, json-minify, json-to-csv/toml/xml/yaml, toml-to-json/yaml, xml-formatter, xml-to-json, yaml-to-json/toml, yaml-viewer (13) | JSON Schema validation, escape/unescape, JSON repair, fold/unfold |
| | **Query**: JSONPath, jq, XPath | — | #672 |
| | **To types**: JSON to TS/Go/C#/Python | — | #655, #1433 |
| | **Diff**: text, JSON (structural), word wrap | text-diff, json-diff | fixes the diff bugs #413, #1666 |
| **Encode** | **Codec**: base64/base64url, URL, HTML entities, binary, unicode escapes, punycode, Morse, NATO (multiple languages) | base64-string-converter, url-encoder, html-entities, text-to-binary, text-to-unicode, text-to-nato-alphabet | charset choice (#1777), punycode, Morse, localised NATO (#794) |
| | **File ↔ Base64 / data URI** | base64-file-converter | gzip of strings (#892) |
| **Crypto & keys** | **Hash & HMAC**: MD5/SHA-1/SHA-2/SHA-3, hex or raw key | hash-text, hmac-generator | hex keys |
| | **Password hashing**: bcrypt, argon2, htpasswd | bcrypt | argon2 (#728), htpasswd (#430) |
| | **Key pairs**: RSA, Ed25519, ECDSA, SSH formats | rsa-key-pair-generator | SSH/Ed25519 (#281) |
| | **Certificates** (new): decode X.509, PEM/DER/PFX conversion, CSR, self-signed certificates | — | the most-requested cluster (#671 and others) |
| | **JWT**: decode, verify, sign | jwt-parser | #1309 |
| | **Encrypt**: AES-GCM/CBC/CTR with IV/key encoding | encryption | more AES modes |
| | Kept as they are: OTP (adding HOTP and reading the secret from a QR code), BIP39, token generator (saved presets, custom character set), password strength | otp…, bip39, token-generator, password-strength-analyser | |
| **IDs** | **ID generator**: UUID v1/v4/v5/v6/v7, ULID, nanoid; decode an ID to its timestamp | uuid-generator, ulid-generator | UUID v7 (#1654) |
| **Network** | **IP / CIDR**: IPv4 and IPv6 subnets, range expand and aggregate, address formats, ULA | ipv4-subnet-calculator, ipv4-range-expander, ipv4-address-converter, ipv6-ula-generator | IPv6 subnets (#354) |
| | **MAC**: generate, vendor lookup | mac-address-generator, mac-address-lookup | |
| | Random port, WireGuard config | random-port-generator | WireGuard (#1536) |
| | **Server-side [S]:** DNS lookup, TLS checker, HTTP headers, my IP | — | #831, #578 |
| **Text** | **Transform**: case, slug, numeronym, obfuscate, find/replace | case-converter, slugify-string, numeronym-generator, string-obfuscator | find/replace (#1089) |
| | **Lines**: sort, dedupe, trim, join/split, list formats | list-converter | #824, #1513 |
| | Stats, lorem, ASCII art (fonts bundled), regex tester plus regex cheat sheet, data masking | text-statistics, lorem-ipsum-generator, ascii-text-drawer, regex-tester, regex-memo | log anonymiser (#765) |
| **Time** | **Date & time**: convert (including μs/ns timestamps), time zones, date arithmetic | date-time-converter | #429, #783 |
| | Cron (next run times), stopwatch, ETA | crontab-generator, chronometer, eta-calculator | |
| **Numbers** | **Units**: temperature, bytes, data rate, percentage | temperature-converter, percentage-calculator | bytes and rates (#1160) |
| | Base converter (uppercase option), Roman numerals, math, RAID calculator | integer-base-converter, roman-numeral-converter, math-evaluator | RAID (#730) |
| **Web** | **URL** (repeated query params, fragment), user agent, meta tags, HTTP status codes, MIME types, keycodes, device info, safelink decoder, basic-auth header | url-parser, user-agent-parser, meta-tag-generator, http-status-codes, mime-types, keycode-info, device-information, safelink-decoder, basic-auth-generator | |
| | **Markdown & HTML**: MD→HTML, HTML→MD, HTML→text, MD tables, rich-text editor | markdown-to-html, html-wysiwyg-editor | #538, #1035, #542 |
| | **Codes**: QR generate and read, Wi-Fi QR (WPA3), barcodes generate and read, SVG export and logo | qr-code-generator, wifi-qr-code-generator | QR reader (#656), barcodes (#437) |
| | **Media**: colour converter, SVG placeholder, emoji picker, camera recorder, image conversion and EXIF removal | color-converter, svg-placeholder-generator, emoji-picker, camera-recorder | #1313 |
| **DevOps** | **Containers**: docker run ↔ compose (no `version:` key) ↔ Kubernetes | docker-run-to-docker-compose-converter | reverse direction (#546), Kubernetes |
| | chmod (including umask), git cheat sheet, benchmark builder, folder tree diagram | chmod-calculator, git-memo, benchmark-builder | umask (#670), folder tree (#938) |
| **Validate** | IBAN, phone, email normaliser, PDF signature (eIDAS) | iban-…, phone-…, email-normalizer, pdf-signature-checker | |

**Extensions beyond parity (after v1):**
1. **Pipelines:** chain modes with matching typed I/O (for example base64-decode → gunzip → Format Studio), and share the chain as a URL. This is what the "JSON toolbox" requests (#1199) are really asking for.
2. **API pipelines:** `POST /api/v1/pipeline` takes a chain of tool modes in one call.
3. **Plugin packs:** a third party can ship a tool folder as an npm package and enable it via config. This keeps niche tools (such as Chinese financial numerals, #891) out of the core repo.
4. **More server tools:** whois, GeoIP, an HTTP client and curl converter (through a proxy, because of CORS).

## Milestones
1. **Skeleton:**
   - pnpm monorepo, CI (tests, licence check, CSP check, OpenAPI diff, Trivy)
   - registry with modes, schemas and aliases
   - layout, search, theme, i18n, URL and localStorage state
   - runtime config and BASE_PATH
   - Hono server with netguard, generated API and OpenAPI, token auth, worker pool
   - CLI
   - Docker image
   - reference tools that exercise every pattern (UI + API + CLI): **Codec**, **ID generator**, **JWT**, **Format Studio** (JSON↔YAML only), **File↔Base64** (binary I/O) and **DNS lookup [S]**
2. **Parity in batches by category** (the order in the table above). An alias test checks that all 88 old slugs resolve.
3. **Additions from the issues**, ranked: Certificates, network tools [S], key pairs, QR/barcode reader, IPv6, units, time zones, query, to-types.
4. **v1.0:** release (GHCR multi-arch), docs, Weblate. Then the extensions above.

## My calls (please check)
- **Frontend:** Astro + Svelte 5 islands with Tailwind and daisyUI.
- **Server:** Hono on **Node 24**, run on a distroless image. I chose Node over a Bun-compiled binary because it's more mature and its CVE scanning tools are better.
- **Server libraries:** valibot for schemas; `hono-openapi` + Scalar for the docs; `ipaddr.js` + a custom DNS `lookup` for netguard; `piscina` for the worker pool.
- **Merging into workbenches:** the 88 old tools map to about 45 tools with modes, and all old slugs stay as aliases.
- **i18n from day one** (changed after the issue analysis).
- **Libraries:**
  - `lossless-json`, `@noble/hashes`, `@noble/curves`, `hash-wasm` (argon2/bcrypt), `@peculiar/x509` (certificates)
  - `zxing-wasm` (QR and barcode reading), `smol-toml`, CodeMirror 6
  - each has its maintenance and licence checked when it's added
- **No built-in auth.** Use a proxy that handles auth instead.
- **Placeholder name** "tooly".

## Left to the builder
- Visual design
- Icon set (Tabler, MIT)
- How modes are laid out within a workbench
- Caching of server-tool results

## Verification
- **Tests:** `pnpm test` (core services, property-based round-trips, server middleware) and `pnpm e2e` (a Playwright smoke test for every tool and mode, zero CSP violations, and every one of the 88 legacy slugs redirecting).
- **API contract test:** generated from the manifests. For every mode with `api: true`, a sample input is posted to the API and the result must be byte-identical to `run()` in the browser and to the CLI output. Invalid input must return a 400 problem+json response. Calls without a token must get 401.
- **API security checks:**
  - a request body over the cap returns 413
  - an argon2 call with a very high memory cost is stopped by the worker time limit while the server stays responsive
  - the logs contain no payload content
- **Network isolation:** with `SERVER_TOOLS=off`, the browser makes zero network requests while browser-side tools are used.
- **Docker:** run as nonroot with a read-only filesystem and `BASE_PATH=/tools`. Behind a reverse proxy, search works, Codec round-trips emoji, and DNS lookup works.
- **SSRF:** netguard rejects 127.0.0.1, 169.254.169.254, 10/8 and hosts that resolve to private addresses.
- **Regression cases from the issues** become test cases:
  - a 2^63 integer survives JSON round-trips
  - astral characters survive base64
  - repeated query params are kept
  - μs timestamps convert correctly

## After approval
Commit the design to `docs/superpowers/specs/2026-11-11-tooly-rewrite-design.md` (after `git init`), then write the implementation plan for Milestone 1 using the model the user picks.
