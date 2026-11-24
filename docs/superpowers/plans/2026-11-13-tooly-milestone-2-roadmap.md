# tooly Milestone 2 Roadmap: parity with it-tools

**Goal:** every capability of the old it-tools site exists in tooly (web UI, API and CLI), and every old URL slug
redirects to the right tool and mode.

**Spec:** `docs/superpowers/specs/2026-11-11-tooly-rewrite-design.md` (sections "Restructure" and "Milestones", item 2).

Milestone 2 is about 50 tools. One plan for all of them would be several thousand lines and would be written before
the first batch has taught us anything, so it is split into **five batch plans**. Each batch ends with working,
releasable software on its own branch. This roadmap fixes what is decided for the whole milestone; each batch gets its
own plan file, written when the batch before it is merged.

| Batch | Plan file | Contents | Status |
|---|---|---|---|
| 2A | `2026-11-13-tooly-milestone-2a-foundations-data-encode.md` | Milestone 1 carry-overs, the generic form UI, Data formats, Encode | done |
| 2B | `2026-11-14-tooly-milestone-2b-crypto.md` | Crypto | done |
| 2C | `2026-11-16-tooly-milestone-2c-network-text.md` | Network, Text, two items parked in 2B | done |
| 2D | `2026-11-18-tooly-milestone-2d-time-numbers-validate.md` | Time, Numbers, Validate, clean-up parked in 2C (the PDF signature checker gets its own plan, 2F) | done |
| 2E | `2026-11-20-tooly-milestone-2e-web-devops.md` | Web, DevOps, third-party notices for the web build | done |
| 2F | `2026-11-23-tooly-milestone-2f-pdf-signature.md` | PDF signature checker (own plan: pkijs and an own /ByteRange reader), parity close-out | done |

**Milestone 2 is complete:** all six batches (2A to 2F) are done and every old slug resolves.

## Rules for the whole milestone

- **Parity only.** A tool does what the old tool did. "Additions from issues" in the spec table are Milestone 3,
  except where a bug fix is the whole point of the rewrite (lossless integers, Unicode correctness).
- **Clean room.** Behaviour comes from the tool's name, public standards and the public site's visible behaviour.
  Nobody opens it-tools source, tests or translations. Cheat-sheet content (regex, git) is written from scratch.
- **Old slugs:** `packages/tools/src/legacySlugs.ts` (created in 2A) is the single list. A test fails when a listed slug
  neither resolves nor is marked pending. After 2F the pending list is empty (`PENDING_LEGACY_SLUGS` is `[]`).
- **UI:** a tool uses the generic form UI (2A, Task 6) unless its plan task says it needs a custom one.
- **Dependencies:** each batch plan names its libraries. Every one is checked at the time it is added: licence on the
  allowlist, maintained, exact pin, no network use in the browser. Candidates below are proposals, not approvals.

## Tools by batch

"Old slugs" are the URL paths of the public it-tools site, **written from memory and not yet verified** (the site
was unreachable from the planning machine). 2A Task 1 records them; please check the list against the old site's menu.

### 2A: Data formats, Encode

| Tool (slug) | Modes | Old slugs | Library (licence) |
|---|---|---|---|
| `format` (extend) | convert, validate; adds TOML, XML, CSV output | json-prettify, json-minify, yaml-prettify, json-to-yaml-converter, yaml-to-json-converter, json-to-toml, toml-to-json, toml-to-yaml, yaml-to-toml, json-to-xml, xml-to-json, xml-formatter, json-to-csv | smol-toml (BSD-3), fast-xml-parser (MIT), papaparse (MIT) |
| `sql-format` | format | sql-prettify | sql-formatter (MIT) |
| `diff` | text, json | text-diff, json-diff | diff (BSD-3) |
| `codec` (extend) | adds `nato` | text-to-nato-alphabet | — |

### 2B: Crypto

| Tool | Modes | Old slugs | Library candidates |
|---|---|---|---|
| `hash` | digest, hmac | hash-text, hmac-generator | @noble/hashes (MIT) |
| `password-hash` | hash, verify (bcrypt) | bcrypt | bcryptjs (BSD-3-Clause; hash-wasm needs WebAssembly, which the CSP forbids) |
| `key-pair` | generate (RSA 2048, 3072, 4096) | rsa-key-pair-generator | WebCrypto, no package |
| `encrypt` | encrypt, decrypt (AES) | encryption | WebCrypto, no package |
| `otp` | generate, verify, new-secret (TOTP) | otp-generator | otpauth (MIT) |
| `bip39` | generate, to-entropy, from-entropy | bip39-generator | @scure/bip39 (MIT) |
| `token` | generate | token-generator | — |
| `password-strength` | analyse | password-strength-analyser | @zxcvbn-ts/core, language-common, language-en (MIT) |

Decision for 2B: the `encrypt` tool offers AES only. Decrypt also reads the OpenSSL `Salted__` passphrase format
(AES-256-CBC, MD5 key derivation, Base64 input), so old AES outputs still decrypt. The legacy tool's TripleDES, RC4 and
Rabbit ciphers are dropped as insecure.

### 2C: Network, Text

| Tool | Modes | Old slugs | Library candidates |
|---|---|---|---|
| `ip` | subnet, range, convert, ula | ipv4-subnet-calculator, ipv4-range-expander, ipv4-address-converter, ipv6-ula-generator | ipaddr.js (MIT, already used) |
| `mac` | generate, lookup | mac-address-generator, mac-address-lookup | `oui-data` (BSD-2-Clause), cut to prefix and organisation name by `packages/core/scripts/generate-oui.ts` and loaded on use |
| `random-port` | generate | random-port-generator | — |
| `text-transform` | case, slug, numeronym, obfuscate | case-converter, slugify-string, numeronym-generator, string-obfuscator | change-case (MIT) |
| `lines` | convert | list-converter | — |
| `text-stats` | count | text-statistics | `Intl.Segmenter`, no package |
| `lorem` | generate | lorem-ipsum-generator | — |
| `ascii-art` | draw | ascii-text-drawer | figlet (MIT), fonts bundled |
| `regex` | test, cheat-sheet | regex-tester, regex-memo | — |

### 2D: Time, Numbers, Validate

| Tool | Modes | Old slugs | Library candidates |
|---|---|---|---|
| `date-time` | convert | date-converter | no library (platform Date, UTC only) |
| `cron` | explain | crontab-generator | cronstrue (MIT) |
| `stopwatch` | run (`api: false`) | chronometer | — |
| `eta` | calculate | eta-calculator | — |
| `units` | temperature, percentage | temperature-converter, percentage-calculator | — |
| `base` | convert | base-converter | — (BigInt) |
| `roman` | to-roman, from-roman | roman-numeral-converter | — |
| `math` | evaluate | math-evaluator | mathjs (Apache-2.0), scalar expressions only, allowlist |
| `iban` | validate | iban-validator-and-parser | ibantools (MIT or MPL-2.0, taken under MIT) |
| `phone` | parse | phone-parser-and-formatter | libphonenumber-js (MIT) |
| `email-normalize` | normalize | email-normalizer | email-normalizer (MIT) |

### 2E: Web, DevOps (done)

What was built. Twenty tools: fourteen with API modes, six browser-only (`api: false`, marked with an asterisk).

| Tool | Modes | Old slugs | Libraries |
|---|---|---|---|
| `url` | parse | url-parser | WHATWG `URL`, no package |
| `user-agent` | parse | user-agent-parser | bowser (MIT); not ua-parser-js 2 (AGPL) |
| `meta-tags` | generate | og-meta-generator | — |
| `http-status` | list | http-status-codes | — |
| `mime` | by-extension, by-type, list | mime-types | mime-db (MIT) |
| `keycode` | watch* | keycode-info | — |
| `device-info` | show* (shown as "Screen and system info") | device-information | — |
| `safelink` | decode | safelink-decoder | — |
| `basic-auth` | generate | basic-auth-generator | — |
| `markdown` | to-html (`heavy`, 20,000 characters, two input bounds; no preview) | markdown-to-html | micromark and micromark-extension-gfm (MIT), not markdown-it |
| `rich-text` | edit* (plain-text paste only; 25,000 characters, 800 blocks, 10 levels) | html-wysiwyg-editor | Tiptap 3.35.0 (MIT) on the main thread of its page |
| `qr` | text, wifi | qrcode-generator, wifi-qrcode-generator | uqr (MIT), SVG only |
| `color` | convert | color-converter | culori (MIT) through `culori/fn` |
| `svg-placeholder` | generate | svg-placeholder-generator | — |
| `emoji` | search* | emoji-picker | unicode-emoji-json (MIT) |
| `camera` | record* ("Stop camera" keeps the photo and clip) | camera-recorder | — (CSP gained `media-src 'self' blob:`) |
| `containers` | run-to-compose | docker-run-to-docker-compose-converter | own code (shell-word splitter and option table), not composerize |
| `chmod` | calculate | chmod-calculator | — |
| `git-cheat-sheet` | list | git-memo | — |
| `benchmark` | build* | benchmark-builder | — |

2E also gave the web build a `THIRD_PARTY_LICENSES.txt` of its own. Left for 2F: the PDF signature checker.

2F ends with the parity close-out (it brings the last slug, `pdf-signature-checker`): the pending list is empty, the e2e
alias spec covers every old slug in both locales, and the README lists the mapping from old to new.

## Carried from Milestone 1 (all in 2A)

| Item | 2A task |
|---|---|
| Tool library code ships twice to the browser | 2 |
| `coerceInput` accepts `1e3` and `0x2` | 3 |
| German UI shows English validation detail | 4 |
| Scalar bundle (5 MB) served uncompressed | 5 |
| Performance e2e specs depend on wall-clock timing | 13 |
| Parked minors from the final review | 13 |
