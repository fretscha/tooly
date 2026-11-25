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

## Tools

| Tool                         | Slug                | Modes                                                                                            | Runs                                  |
| ---------------------------- | ------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------- |
| ASCII art text               | `ascii-art`         | draw (20 FIGlet fonts, printable ASCII)                                                          | browser                               |
| Base converter               | `base`              | convert (integers in base 2 to 64)                                                               | browser                               |
| Basic-auth header            | `basic-auth`        | generate (the Authorization header from a user name and a password)                              | browser                               |
| Benchmark builder            | `benchmark`         | build (named suites of values to a table of means and variances)                                 | browser only, no API                  |
| BIP39 mnemonics              | `bip39`             | generate, from-entropy, to-entropy (ten word lists, 12 to 24 words)                              | browser                               |
| Camera recorder              | `camera`            | record (photo and clip from a camera; optional sound)                                            | browser only, no API                  |
| Chmod calculator             | `chmod`             | calculate (octal, symbolic and a chmod command from the nine permission bits)                    | browser                               |
| Codec                        | `codec`             | encode, decode (Base64, Base64URL, URL, HTML entities, binary, Unicode escapes, NATO alphabet)   | browser                               |
| Colour converter             | `color`             | convert (CSS colour to hex, RGB, HSL, HWB, LCH, OKLCH, CMYK and its CSS name)                    | browser                               |
| Cron expression explainer    | `cron`              | explain (English description of a cron expression)                                               | browser                               |
| Date and time converter      | `date-time`         | convert (Unix units, ISO 8601, RFC 7231, MongoDB ObjectId, Excel serial; UTC only)               | browser                               |
| Diff                         | `diff`              | text, json                                                                                       | browser                               |
| DNS lookup                   | `dns-lookup`        | lookup                                                                                           | server, only with `SERVER_TOOLS=true` |
| Docker run to Compose        | `containers`        | run-to-compose (a `docker run` command to a Compose file)                                        | browser                               |
| Email normaliser             | `email-normalize`   | normalize (Gmail, Googlemail, Live, Outlook and Hotmail rules; one address per line)             | browser                               |
| Emoji picker                 | `emoji`             | search (1,914 emoji by name, copy on click)                                                      | browser only, no API                  |
| Encrypt and decrypt (AES)    | `encrypt`           | encrypt, decrypt (AES-256-GCM with a passphrase; decrypt also reads OpenSSL `Salted__`)          | browser                               |
| ETA calculator               | `eta`               | calculate                                                                                        | browser                               |
| File to Base64               | `file-base64`       | encode, decode                                                                                   | browser                               |
| Format Studio                | `format`            | convert (JSON, YAML, TOML, XML; CSV as output), validate                                         | browser                               |
| Git cheat sheet              | `git-cheat-sheet`   | list (everyday commands in ten sections)                                                         | browser                               |
| Hash and HMAC                | `hash`              | digest, hmac (MD5, SHA-1, SHA-2, SHA-3, RIPEMD-160)                                              | browser                               |
| HTTP status codes            | `http-status`       | list (the 62 assigned codes, searchable)                                                         | browser                               |
| IBAN validator               | `iban`              | validate (country, bank, branch and account number)                                              | browser                               |
| ID generator                 | `id`                | generate (UUID v1/v4/v5/v6/v7, ULID, nanoid), inspect                                            | browser                               |
| IP addresses                 | `ip`                | subnet, range, convert (IPv4), ula (IPv6 unique local prefix)                                    | browser                               |
| JWT                          | `jwt`               | decode, verify, sign                                                                             | browser                               |
| Key codes                    | `keycode`           | watch (key, code, location and modifiers of the last key pressed)                                | browser only, no API                  |
| List converter               | `lines`             | convert (one item per line to a separated list: trim, de-duplicate, sort, prefixes and suffixes) | browser                               |
| Lorem ipsum generator        | `lorem`             | generate                                                                                         | browser                               |
| MAC addresses                | `mac`               | generate, lookup (vendor from the IEEE registries)                                               | browser                               |
| Markdown to HTML             | `markdown`          | to-html (CommonMark and GitHub Flavored Markdown to HTML source)                                 | browser                               |
| Math evaluator               | `math`              | evaluate (scalar expressions: numbers, units, complex numbers; allowlisted functions)            | browser                               |
| Meta tags                    | `meta-tags`         | generate (Open Graph and Twitter tags)                                                           | browser                               |
| MIME types                   | `mime`              | by-extension, by-type, list (from mime-db)                                                       | browser                               |
| One-time passwords           | `otp`               | generate, verify, new-secret (TOTP, RFC 6238)                                                    | browser                               |
| Outlook safelink decoder     | `safelink`          | decode                                                                                           | browser                               |
| Password hashing (bcrypt)    | `password-hash`     | hash, verify                                                                                     | browser                               |
| Password strength            | `password-strength` | analyse                                                                                          | browser                               |
| PDF signature checker        | `pdf-signature`     | check (whether each signature still matches the file, and who signed; no trust decision)         | browser                               |
| Phone number parser          | `phone`             | parse (validity, country, type, international, national, E.164 and RFC 3966 forms)               | browser                               |
| QR code generator            | `qr`                | text, wifi (SVG, four error correction levels, colours)                                          | browser                               |
| Random port                  | `random-port`       | generate                                                                                         | browser                               |
| Regex tester and cheat sheet | `regex`             | test, cheat-sheet (JavaScript flavour)                                                           | browser                               |
| Rich-text editor             | `rich-text`         | edit (formatted text with its HTML source)                                                       | browser only, no API                  |
| Roman numerals               | `roman`             | to-roman, from-roman (1 to 3999)                                                                 | browser                               |
| RSA key pair generator       | `key-pair`          | generate (RSA 2048, 3072, 4096; PEM)                                                             | browser                               |
| Screen and system info       | `device-info`       | show (what this browser reports about screen and system)                                         | browser only, no API                  |
| SQL formatter                | `sql-format`        | format                                                                                           | browser                               |
| Stopwatch                    | `stopwatch`         | run (start, stop, lap, reset)                                                                    | browser only, no API                  |
| SVG placeholder generator    | `svg-placeholder`   | generate (SVG and Base64 data URI)                                                               | browser                               |
| Text statistics              | `text-stats`        | count                                                                                            | browser                               |
| Text transform               | `text-transform`    | case, slug, numeronym, obfuscate                                                                 | browser                               |
| Token generator              | `token`             | generate                                                                                         | browser                               |
| Units                        | `units`             | temperature (eight scales), percentage                                                           | browser                               |
| URL parser                   | `url`               | parse (parts of a URL and its query parameters)                                                  | browser                               |
| User-agent parser            | `user-agent`        | parse (browser, engine, operating system and device type)                                        | browser                               |

The URLs of the old it-tools slugs that these tools replace (`json-prettify`, `text-diff`, `sql-prettify`, ...) redirect
to the right tool and mode. No old slug is pending any more (`PENDING_LEGACY_SLUGS` in
`packages/tools/src/legacySlugs.ts` is empty). The tables below are complete: each of the 86 old slugs has a row in
exactly one of them, and a test pins that list to the tools' aliases.

### Old URLs of the data tools

| Old URL                    | Opens                                       |
| -------------------------- | ------------------------------------------- |
| `/base64-string-converter` | `/codec`, encode (base64)                   |
| `/url-encoder`             | `/codec`, encode (url)                      |
| `/html-entities`           | `/codec`, encode (html-entities)            |
| `/text-to-binary`          | `/codec`, encode (binary)                   |
| `/text-to-unicode`         | `/codec`, encode (unicode-escape)           |
| `/text-to-nato-alphabet`   | `/codec`, encode (nato)                     |
| `/base64-file-converter`   | `/file-base64`, encode                      |
| `/text-diff`               | `/diff`, text                               |
| `/json-diff`               | `/diff`, json                               |
| `/json-prettify`           | `/format`, convert (json to json)           |
| `/json-minify`             | `/format`, convert (json to json, indent 0) |
| `/yaml-prettify`           | `/format`, convert (yaml to yaml)           |
| `/xml-formatter`           | `/format`, convert (xml to xml)             |
| `/json-to-yaml-converter`  | `/format`, convert (json to yaml)           |
| `/yaml-to-json-converter`  | `/format`, convert (yaml to json)           |
| `/json-to-toml`            | `/format`, convert (json to toml)           |
| `/toml-to-json`            | `/format`, convert (toml to json)           |
| `/toml-to-yaml`            | `/format`, convert (toml to yaml)           |
| `/yaml-to-toml`            | `/format`, convert (yaml to toml)           |
| `/json-to-csv`             | `/format`, convert (json to csv)            |
| `/json-to-xml`             | `/format`, convert (json to xml)            |
| `/xml-to-json`             | `/format`, convert (xml to json)            |
| `/sql-prettify`            | `/sql-format`, format                       |

### Old URLs of the identifier tools

| Old URL           | Opens                     |
| ----------------- | ------------------------- |
| `/uuid-generator` | `/id`, generate (uuid-v4) |
| `/ulid-generator` | `/id`, generate (ulid)    |
| `/jwt-parser`     | `/jwt`, decode            |

### Old URLs of the crypto tools

| Old URL                       | Opens                         |
| ----------------------------- | ----------------------------- |
| `/hash-text`                  | `/hash`, digest               |
| `/hmac-generator`             | `/hash`, hmac                 |
| `/bcrypt`                     | `/password-hash`, hash        |
| `/rsa-key-pair-generator`     | `/key-pair`, generate         |
| `/encryption`                 | `/encrypt`, encrypt           |
| `/otp-generator`              | `/otp`, generate              |
| `/bip39-generator`            | `/bip39`, generate            |
| `/token-generator`            | `/token`, generate            |
| `/password-strength-analyser` | `/password-strength`, analyse |

### Old URLs of the network tools

| Old URL                   | Opens                    |
| ------------------------- | ------------------------ |
| `/ipv4-subnet-calculator` | `/ip`, subnet            |
| `/ipv4-range-expander`    | `/ip`, range             |
| `/ipv4-address-converter` | `/ip`, convert           |
| `/ipv6-ula-generator`     | `/ip`, ula               |
| `/random-port-generator`  | `/random-port`, generate |
| `/mac-address-generator`  | `/mac`, generate         |
| `/mac-address-lookup`     | `/mac`, lookup           |

### Old URLs of the text tools

| Old URL                  | Opens                        |
| ------------------------ | ---------------------------- |
| `/case-converter`        | `/text-transform`, case      |
| `/slugify-string`        | `/text-transform`, slug      |
| `/numeronym-generator`   | `/text-transform`, numeronym |
| `/string-obfuscator`     | `/text-transform`, obfuscate |
| `/list-converter`        | `/lines`, convert            |
| `/text-statistics`       | `/text-stats`, count         |
| `/lorem-ipsum-generator` | `/lorem`, generate           |
| `/ascii-text-drawer`     | `/ascii-art`, draw           |
| `/regex-tester`          | `/regex`, test               |
| `/regex-memo`            | `/regex`, cheat-sheet        |

### Old URLs of the time tools

| Old URL              | Opens                 |
| -------------------- | --------------------- |
| `/date-converter`    | `/date-time`, convert |
| `/crontab-generator` | `/cron`, explain      |
| `/eta-calculator`    | `/eta`, calculate     |
| `/chronometer`       | `/stopwatch`, run     |

### Old URLs of the numbers tools

| Old URL                    | Opens                 |
| -------------------------- | --------------------- |
| `/temperature-converter`   | `/units`, temperature |
| `/percentage-calculator`   | `/units`, percentage  |
| `/base-converter`          | `/base`, convert      |
| `/roman-numeral-converter` | `/roman`, to-roman    |
| `/math-evaluator`          | `/math`, evaluate     |

### Old URLs of the validate tools

| Old URL                       | Opens                         |
| ----------------------------- | ----------------------------- |
| `/iban-validator-and-parser`  | `/iban`, validate             |
| `/email-normalizer`           | `/email-normalize`, normalize |
| `/phone-parser-and-formatter` | `/phone`, parse               |
| `/pdf-signature-checker`      | `/pdf-signature`, check       |

### Old URLs of the web tools

| Old URL                      | Opens                        |
| ---------------------------- | ---------------------------- |
| `/url-parser`                | `/url`, parse                |
| `/user-agent-parser`         | `/user-agent`, parse         |
| `/og-meta-generator`         | `/meta-tags`, generate       |
| `/http-status-codes`         | `/http-status`, list         |
| `/mime-types`                | `/mime`, by-extension        |
| `/keycode-info`              | `/keycode`, watch            |
| `/device-information`        | `/device-info`, show         |
| `/safelink-decoder`          | `/safelink`, decode          |
| `/basic-auth-generator`      | `/basic-auth`, generate      |
| `/markdown-to-html`          | `/markdown`, to-html         |
| `/html-wysiwyg-editor`       | `/rich-text`, edit           |
| `/qrcode-generator`          | `/qr`, text                  |
| `/wifi-qrcode-generator`     | `/qr`, wifi                  |
| `/color-converter`           | `/color`, convert            |
| `/svg-placeholder-generator` | `/svg-placeholder`, generate |
| `/emoji-picker`              | `/emoji`, search             |
| `/camera-recorder`           | `/camera`, record            |

### Old URLs of the DevOps tools

| Old URL                                   | Opens                         |
| ----------------------------------------- | ----------------------------- |
| `/docker-run-to-docker-compose-converter` | `/containers`, run-to-compose |
| `/chmod-calculator`                       | `/chmod`, calculate           |
| `/git-memo`                               | `/git-cheat-sheet`, list      |
| `/benchmark-builder`                      | `/benchmark`, build           |

### Browser support

Browser tools run in a module Web Worker, so the page stays responsive and a runaway input is stopped after 5 seconds.
A browser without module Web Workers (Chrome and Edge 80, Firefox 114, Safari 15 are the first versions with them)
cannot run the browser-side modes: they report the error code `internal` ("The tool could not be started."). There is
deliberately no fallback that runs the code on the page's main thread, because it could not be interrupted. Server
tools and the HTTP API do not depend on the browser. The RSA key pair generator and encrypt and decrypt need WebCrypto,
which browsers offer only on a secure page (HTTPS or localhost): on a page served over plain `http://` from another
host they report `webcrypto-unavailable`.

### Known limits

- **Format Studio, TOML:** date-times, local date-times and local times keep millisecond precision only: a finer
  fraction is cut (`.9996` becomes `.999`, not rounded), and one without a fraction gains `.000`. A local date is
  unchanged. TOML to TOML keeps floats and integers apart, but writes them in one spelling (`1e3` becomes `1000.0`,
  `0xff` becomes `255`) and `-0.0` as `0.0`. Integers must fit in 64 bits (signed), on reading and on writing.
- **Format Studio, CSV output:** with formula neutralising on, header cells are neutralised as well as data cells (a
  leading `=`, `+`, `-`, `@`, tab or carriage return gets an apostrophe in front). Numbers are data and stay as they
  are.
- **Format Studio, XML:** entity declarations (`<!ENTITY ...`, as in a DOCTYPE) are refused. A character reference to a
  character XML forbids (`&#x0;`) is refused too, but that error carries no line or column.
- **Format Studio, YAML:** value limits. A YAML document with more than 150,000 values and separators
  (`MAX_YAML_TOKENS` in `packages/core/src/format/limits.ts`; comments, blank lines and document markers do not count)
  is refused before it is parsed, and one with more than 200,000 values once aliases are expanded (`MAX_YAML_NODES`,
  same file) is refused after it. YAML output is refused above `MAX_YAML_NODES` values too. The input character limit
  alone does not bound memory: the YAML library needs several hundred bytes per value. Measured at the token limit in
  a worker with the server's tools loaded, the costliest input found is invalid: a chain of empty mapping values
  (`: : : : : : : :` on every line) needs about 216 MB of the server's 256 MB worker heap. Next are an unclosed `[`
  on every line (about 185 MB, refused for its nesting depth), single `: ` lines (about 180 MB) and valid nested
  sequences `- - - 1` (about 164 MB). An invalid document reports at most 20 errors, and the cost of the errors the
  library finds beyond those is bounded: input with an error on every token exhausted the heap before. A flat list of
  75,000 items, or 50,000 `key: value` lines (about 107 MB), fits. Duplicate keys are found in linear time, through
  the library's `uniqueKeys` option: 50,000 keys validate in well under a second. The bookkeeping that needs costs
  memory until the composition ends (the costliest key-driven shape, 75,000 `? :` lines, about 168 MB, is below the
  shapes above), and if it ever falls out of step with the library the call fails with an error instead of reporting a
  wrong answer.
- **Diff:** `ignoreWhitespace` applies to line and word granularity only; it has no effect on characters. Texts that
  need more than 4,000 edits (`MAX_EDIT_LENGTH` in `packages/core/src/diff/text.ts`, counted in lines, words or
  characters) are refused with `diff-too-large`; try a coarser granularity. The text change list in the web UI shows at
  most 500 entries and says how many it left out; the unified patch next to it has every change. The JSON mode returns
  at most 1,000 changes and reports `truncated` beyond that.
- **Password hashing (bcrypt):** the cost is 4 to 14 (a hash asking for more is refused with `cost-too-high` before any
  work, so a hostile hash cannot keep the worker busy). A password may be at most 72 bytes in UTF-8, counted in bytes
  rather than characters; a longer one is refused instead of being cut, because bcrypt would otherwise ignore the rest.
  Hashes are written with the `$2b$` prefix; `$2a$`, `$2b$` and `$2y$` are accepted for verification.
- **RSA key pair generator:** RSA 2048, 3072 and 4096 bit only, as PEM (public key SPKI, private key PKCS#8). Each call
  makes a fresh random key that cannot be reproduced. A 4096 bit key can take longer than the 5 second limit on a slow
  device; the usual timeout error appears and you try again.
- **Encrypt and decrypt (AES):** text is encrypted with a passphrase as `TLY1` (AES-256-GCM, key from PBKDF2-HMAC-SHA256
  with 600,000 iterations, a fresh random salt and IV per call, so the same input never gives the same ciphertext) and
  written as one Base64 string. Decrypt reads `TLY1` and, read-only, the OpenSSL format with the header `Salted__`:
  AES-256-CBC with the key derived by MD5, as `openssl enc -aes-256-cbc -md md5 -a` writes it. The input must be Base64
  (`-a`); binary files are not read. Current OpenSSL defaults to `-md sha256`, whose output this tool cannot read. The
  OpenSSL format has no authentication, so a wrong passphrase is not always detected: about one in 256 wrong
  passphrases passes the padding check and is then refused only if the result is not valid UTF-8. Text is at most
  1,000,000 characters, a ciphertext at most 4,100,000 characters, a passphrase 1 to 1,024 characters; line breaks and
  spaces in a pasted ciphertext are ignored. Wrong passphrase, changed ciphertext and non-text content all give the
  same `decrypt-failed` error. The legacy tool's TripleDES, RC4 and Rabbit ciphers are not offered, and the passphrase
  is never stored or put in the URL. Through the HTTP API a request body is at most `MAX_BODY_BYTES` (1,048,576 bytes
  by default), so the ciphertext of an ASCII text over about 786,000 characters is refused with 413 on decrypt, though
  its encryption succeeded; raise `MAX_BODY_BYTES`, or decrypt it in the web UI or the CLI.
- **Password strength:** at most 256 characters (the zxcvbn-ts limit is set to the same number). The warning and the
  suggestions are the library's English texts in both languages. The crack time assumes an attacker with the stored
  hashes who tries 10,000 guesses per second; a fast hash would be cracked much sooner. The English dictionaries add
  about 820 KiB (gzip) to the tool's download, loaded the first time it runs.
- **SQL formatter:** at most 100,000 characters, 2,000 statements (semicolons), 256 levels of parentheses or square
  brackets, 500 `CASE` words, and a total nesting budget so that many deep nests in one text are refused too. These
  checks count raw characters, so brackets, semicolons and the word `case` inside string literals or comments count
  as well. Unusual input that slips past them is stopped by the 5 second time limit instead of a clean error.
- **IP addresses:** IPv4 only for subnet, range and convert: an address is four decimal parts from 0 to 255 with no
  leading zeros, so shorthand, hexadecimal and octal spellings are refused, and an IPv6 address is refused with
  `ipv6-not-supported`. A subnet takes `address/prefix` (0 to 32) or `address/netmask`. A /31 or /32 has no broadcast
  address and every address in it counts as a host. The range mode finds the smallest single CIDR block that holds
  the whole range, which can be larger than the range: the result says how many addresses were asked for and how many
  the block holds. The ULA mode makes a random 40-bit global ID under `fd00::/8` (RFC 4193) with a subnet from 0 to
  65535; every call is random and nothing is stored, so there is no way to get the same prefix again.
- **Random port:** one port from a range inside 1 to 65535 (1024 to 65535 unless narrowed), drawn without modulo bias
  from the environment's secure random source. The smallest port above the largest is refused with `invalid-range`.
  Ports already in use on a machine are not checked.
- **MAC addresses:** the vendor lookup reads a table cut from the IEEE registries (`oui-data` 2.1.60, written on
  2026-11-16 by `pnpm --filter @tooly/core oui:write`). It is not updated at run time, so a prefix registered since then
  is not found. Randomised and locally administered addresses, which phones use for privacy, belong to no vendor and
  are reported as such, and so are multicast addresses. The table is about 1.7 MB (about 550 KiB gzip) and is
  downloaded the first time a lookup runs, not with the generator. A prefix for the generator has at most five
  octets, and the generator makes at most 100 addresses per call.
- **Text transform:** the case styles take at most 100,000 characters, the slug, numeronym and obfuscate modes at most
  10,000, and the obfuscate mode keeps at most 100 characters at each end. Lengths are counted in user-perceived
  characters (grapheme clusters), so an emoji family or a letter with its accent is one. A numeronym word is a run of
  letters, marks and digits, so `don't` is two words and `x2y3` is one.
- **List converter:** the text takes at most 1,000,000 characters and each prefix, suffix and separator at most 50. Lines
  end at `\r\n`, `\n` or `\r`; the line break at the very end of the text does not start another line, and empty text
  has no items. Sorting compares numbers inside text by value (`item2` before `item10`) in English collation order. A
  list that would be longer than the output limit below is refused with `output-too-large` before it is built; only
  long affixes can reach it, since each item can gain up to 100 characters.
- **Text statistics:** the text takes at most 1,000,000 characters. Characters are grapheme clusters, so an emoji
  family counts once, and white space is not counted in "characters without spaces". Words are the word-like segments
  of the English word-boundary rules, so `don't` is one word and punctuation is none. Lines end at `\r\n`, `\n` or
  `\r`; the line break at the very end does not start another line, and empty text has no lines. Bytes are the UTF-8
  length, and a lone surrogate counts 3 bytes, as an encoder writes it.
- **Lorem ipsum:** at most 100 paragraphs of 50 sentences of 50 words (a sentence has up to 3 words more or fewer than
  asked, and at least one). The words come from the `lorem-ipsum` library's list of 62 Latin words, so the text is
  placeholder filler, not Cicero. Every call is random; there is no seed to reproduce a text.
- **ASCII art:** draws printable ASCII (space to `~`) and line breaks only, at most 500 characters: accented letters,
  other scripts, emoji and tabs are refused with `unsupported-characters`. A word (a run of characters without a space
  or a line break) is at most 50 characters; a longer one is refused with `word-too-long`, because the font library's
  wrapping grows much faster than the word (one word of 500 characters took about 30 seconds). Through the HTTP API
  the mode runs in the server's worker pool, under the call time limit. Twenty FIGlet fonts are bundled (they ship in
  the `figlet` package) and each one is downloaded from the site's own origin the first time it is used. Lines wrap at
  spaces to the chosen width (20 to 200); one word longer than the width is broken by the font. The output pane starts
  with line wrapping off, because wrapped art is unreadable: it scrolls sideways, and the "Wrap lines" button turns
  wrapping on.
- **Regex tester:** the JavaScript flavour only (the engine of the browser, the server and the CLI), so lookbehind, named
  groups and the `v` flag work as that engine has them and nothing from PCRE or Python does. The pattern takes at most
  1,000 characters and the text at most 100,000. All matches are listed (the `g` flag is implied and not offered), but
  at most 1,000: the result then says `truncated`. The text the matches and their groups hold is bounded as well (a
  group can repeat the whole text, so 1,000 matches can hold far more characters than the text): above the output
  limit below the call fails with `output-too-large`. Positions are UTF-16 code units, as JavaScript reports them, so
  an emoji is two. A pattern is only ever run in a worker, never on the page's own thread: a pattern that backtracks
  without end is not detected, the browser stops its worker after 5 seconds, and the server's worker pool terminates
  the thread. The CLI applies no time limit to a pattern or to ASCII art: it runs them in your own process, which you
  can interrupt (Ctrl-C). An invalid pattern is reported with a fixed message that does not quote it.
- **Date and time converter:** UTC only: a value without an offset is read as UTC, and every result is UTC. Years 1 to
  9999 only (`out-of-range` outside 0001-01-01T00:00:00Z to 9999-12-31T23:59:59.999Z). Digits below a millisecond are
  dropped, not rounded (toward the past for negative values), so nanosecond timestamps do not round-trip. The value
  takes at most 64 characters. `auto` tells Unix units apart by digit count (up to 11 digits seconds, 12 to 14
  milliseconds, 15 to 17 microseconds, 18 to 20 nanoseconds), so a timestamp near 1970 in milliseconds is read as
  seconds; pick the unit to override it. Excel serial dates are never guessed, are accepted from 61 (1900-03-01) and the
  result is empty (`null`) before that date, where Excel's calendar is wrong. The ObjectId timestamp is empty before
  1970 and after 2106-02-07T06:28:15Z.
- **Cron expression explainer:** the description is English only. An expression has five to seven fields (optional
  seconds in front, optional year at the end) or is a nickname such as `@daily`, and takes at most 200 characters. Any
  expression the library cannot read is reported with a fixed message that does not quote it.
- **ETA calculator:** the items, the amount per span (at most 1e12 each) and the span (at most 1e6 units) must be above
  zero; fractions are allowed. The duration is rounded up to a whole millisecond and written in English (`2d 3h 4m 5s`).
  An end after the year 9999 is refused with `out-of-range` on `total`. The start is read as UTC unless it has an
  offset, takes at most 64 characters, and is the current time when empty.
- **Stopwatch:** runs on the page only and has no HTTP API route or CLI command (`tooly stopwatch run` refuses with
  `browser-only`, and the CLI marks the mode "web app only" wherever it lists it). It reads the browser's monotonic
  clock, so a change of the system time does not move a lap. Nothing is stored or put in the URL: a reload or leaving
  the page starts again from zero. At most 1,000 laps; the Lap button is off after that. Times show whole milliseconds.
- **Units:** a temperature is at most 1e12 in either direction, a percentage number at most 1e15. Every result is rounded
  to six decimals, a half away from zero, and calculated on the decimals as typed, not on binary floats. A temperature
  below absolute zero is refused with `below-absolute-zero`, a `ratio` with a second number of zero and a `change` with
  a first number of zero with `division-by-zero`. A ratio or change too large for a number (a divisor near 5e-324)
  is refused with `out-of-range`. A change is measured against the size of the starting value `a` (its absolute
  value), so a rise from -10 to -5 is +50, where a spreadsheet's `(b - a) / a` gives -50.
- **Base converter:** the value is an integer of at most 1,000 characters (with its minus sign), written in a base from
  2 to 64. Up to base 36 the digits are `0-9a-z`, read in either case; above it the alphabet is `0-9a-zA-Z+/` and is
  case-sensitive. There is no fraction, no `0x` prefix and no separator. The upper-case option applies to results of
  base 36 or less only.
- **Roman numerals:** 1 to 3999 only, in the standard spelling (`MCMXCIV`); the reader takes either case and refuses any
  other spelling of a value (`IIII`, `IM`) with `invalid-roman`. The numeral takes at most 15 characters.
- **IBAN:** at most 64 characters. Only ASCII letters, digits, spaces and hyphens are read; any other character
  (including look-alike letters such as the Kelvin sign) is refused with `invalid-characters`. An IBAN that is not
  valid is a result with its error codes, not an error. Country, bank, branch and account are filled only for a valid
  IBAN of a country that ibantools knows. The result shows a label for each error code, in English and German; the API
  and the command line give the codes. `qr-iban-not-allowed` is never reported, because a QR-IBAN is accepted.
- **Email normaliser:** at most 100,000 characters, one address per line (`\r\n`, `\n` or `\r`). A line that the
  library refuses, or one longer than 320 characters, becomes an empty line and counts as not valid; the result has
  one line per input line, without a final empty line. Only Gmail, Googlemail, Live, Outlook and Hotmail are known:
  other domains are only lower-cased. What the library accepts is passed on: `.a@gmail.com` becomes `a@gmail.com` and
  `a@b..com` stays as it is. A result without a local part (`+a@gmail.com`, which would become `@gmail.com`) is
  refused as not valid.
- **Phone number parser:** at most 64 characters. The numbering data (countries, number types, formats) is as old as
  the pinned libphonenumber-js release (1.13.16) and is not updated at run time. The default country is a two-letter
  code, upper or lower case (`CH`, `ch`); any other spelling, or a country the library does not know, is refused with
  `invalid-country`. Without a plus sign and calling code, a number needs a default country, or it is refused with
  `invalid-phone`, as is text without a number. A number inside text is found (`call +41 44 668 18 00 now`), and an
  extension is kept in the international, national and RFC 3966 forms but not in the E.164 form. A number that is
  not valid is a result with `valid: false`, not an error; its type is empty when the library cannot tell, and its
  country is empty for a number that belongs to no single country (`+800`). The type is the library's code (`mobile`,
  `fixed-line-or-mobile`, ...) in the API and the command line, and a translated label on the page.
  A `tel:` URI is read, with its `ext` parameter; `isub` is dropped, and a `phone-context` that is a domain is refused
  with `invalid-phone`. A `phone-context` starting with `+` is read only when no default country is given.
- **PDF signature checker:** says for each signature whether the bytes it covers are unchanged and whether the signature
  over them matches under the key of the certificate that came with it, and shows who signed. The headline is
  `problems` when an entry failed its check (`digest-mismatch`, `signature-invalid`, `no-signer-certificate`,
  `malformed`); otherwise `not-all-checked` when an entry could not be checked (`unsupported`: the tool then cannot say
  whether the file is unchanged, and an entry that was not checked may hide a change; the signer shown for such an entry
  is what its signature data names, and nothing ties it to this file); otherwise `all-intact` when one of the signatures covers the whole file, and
  `intact-then-changed` when bytes follow the last one (those bytes are signed by nobody). **It does not
  check** whether the signer's certificate is trusted or qualified (no chain is built to a trusted root, no eIDAS
  trusted list is read), whether a certificate was revoked (no CRL or OCSP is fetched; the tool makes no network
  request), timestamp tokens (one is noted, not checked), or which signature a PDF viewer shows (and it reads no
  `/Reason`, `/Location`, `/Name` or field names). A signature says nothing about bytes added after it; only the signer
  of the entry that covers the whole file signed the file as it is now. Bytes added after an earlier signature are
  expected when someone else signed later, and that earlier signer did not sign them. The signing time is the signer's
  own claim; a certificate's dates are compared with that claim, never with today. An empty signing time is normal for
  signatures that keep the claimed time outside the signature data (the CMS), for example in the PDF's signature
  dictionary; the tool then shows none. Limits (`packages/core/src/pdfsig/limits.ts`): a file of at most
  10,485,760 bytes (10 MiB, `file-too-large` above); at most 25 `/ByteRange` entries (`too-many-signatures` above); a
  signature's data at most 262,144 bytes after hex decoding (`unsupported`, detail `contents-too-large`); at most 100
  certificates read per signature (the rest are not listed). The signature data is parsed with at most 5,000 ASN.1 nodes
  and 100 levels of nesting; a real signature above that (one that embeds large revocation lists) is reported
  `unsupported`, detail `too-complex`: a limit of the tool, not a fault of the file. At most 1,048,576 bytes of
  signature data are parsed per file over its distinct signatures (`MAX_PARSED_CMS_BYTES`; entries that share signature
  data count it once): a signature is read only when its data fits in what is left, and one that does not fit is
  `unsupported`, detail `too-complex` too, while a smaller one after it is still read. The first signature is always
  read. A real file meets this only when its distinct signatures together carry more than 1 MiB of signature data
  (about four at the size limit). Measured in Node on the development machine, the costliest parse, 19 distinct
  signatures of 262,141 bytes that are each one long OID in a 10 MB file, takes about 1 second, four of them read
  (5.7 seconds without this limit). Checked formats (`/SubFilter`): `adbe.pkcs7.detached` and `ETSI.CAdES.detached`; any
  other (`adbe.pkcs7.sha1`, `adbe.x509.rsa_sha1`, `ETSI.RFC3161` document timestamps) is listed as `unsupported`. A
  sub-filter the reader cannot read (a name with a byte outside `!` to `~` after `#xx` escapes are decoded, or one it
  cannot reach within its allowance) is shown empty, and the signature data is still checked as a detached signature;
  data that is not one (a document timestamp, a signature that carries its content) is `unsupported`. Text strings in
  the signature dictionary (`/Name`, `/Reason`, also in UTF-16) are skipped by the reader. Checked algorithms: digests SHA-1 (flagged as weak), SHA-256, SHA-384 and
  SHA-512; signatures RSA PKCS#1 v1.5, RSA-PSS (MGF1 with the same hash, trailer field 1) and ECDSA on P-256, P-384 and
  P-521, where the signature's own hash must be the digest algorithm. Brainpool curves, Ed25519 and Ed448 are listed as
  `unsupported`, named by their OID. WebCrypto engines differ in the keys they import, and the answer may not depend
  on the engine, so a key outside what every engine takes is `unsupported` (detail `signature-algorithm`) too: an RSA
  key that is not `rsaEncryption`, has a modulus below 1,024 or above 16,384 bits, or an exponent that is even, 1 or
  2^32 or more; an EC key with explicit curve parameters or a compressed point; and any key WebCrypto refuses. Signatures are found by their `/ByteRange` in the raw bytes, without reading the
  PDF's object tree: one inside a compressed object stream is not seen (a real signature cannot be there), and a
  `/ByteRange` written into a comment or a string is listed as a signature although a PDF viewer would not show it.
  The same signature can be listed more than once: bytes appended after it can declare ranges that include it (that
  entry is not `intact`, and it means the file was changed after that signature), and a file can hold further entries
  with exactly its ranges (those are `intact` too); compare the ranges and the signer of such entries. One or two bytes after the
  signed range, such as a line break added by a transfer, also give `intact-then-changed`: look at "Bytes added
  afterwards". Files prepared for long-term validation (LTV) often carry supporting data (such as certificate status
  information) added after the last signature (then `intact-then-changed`) or a document timestamp (sub-filter
  `ETSI.RFC3161`, listed as `unsupported`, so the result is `not-all-checked`): neither means that the signatures shown as
  intact were broken. Dates are UTC to the second; a
  signing time that is not a plain UTC time ending in `Z` is reported as absent. Names are RFC 4514 strings in which
  invisible, bidirectional and control characters are written as `\XX` UTF-8 byte pairs; a name longer than 1,024
  characters is cut there (never inside an escape) and ends in `…`; a serial number is the hex of
  its encoded bytes (a leading `00` kept), and it and the dotted OID of an unknown algorithm or curve are cut the same
  way (between hex pairs, after a whole arc). The largest result at the limits (25 entries sharing one signature of 100
  certificates, every such string at the bound) measured, in Node on the development machine, 8,084,790 characters of strings: under the
  server's 8 MiB output cap (`MAX_OUTPUT_BYTES`, which counts those characters) by about 300,000, and 10 to 13.5 MB as
  JSON. Through the HTTP API a request body is at most `MAX_BODY_BYTES` (1,048,576
  bytes by default), so PDFs above about 1 MiB are refused with 413; set `MAX_BODY_BYTES=11534336` (11 MiB) to accept 10
  MiB files sent as a raw or multipart body (a JSON body carries the file as Base64, a third larger), or check them in
  the web UI or the CLI.
- **Math evaluator:** scalar expressions only, in a part of the expression language of mathjs 15, at most 1,000
  characters, evaluated with a fresh scope each time (variables and functions do not carry over). Every expression is
  checked against an allowlist before it runs, and anything else is refused with `function-disabled`.
  - **Accepted:** numbers, booleans, complex numbers and units (`5 cm to inch`); operators, variables, user functions
    such as `f(x) = x^2`, and conditionals. A user function is defined by a statement of its own and called by its
    name; it cannot be defined inside another function or a call, passed as an argument, returned or assigned to
    another name (`function-disabled`). Also accepted: a fixed list of 112 functions (arithmetic, trigonometry,
    comparison, statistics over their arguments such as `max(1, 5, 3)`, special functions and number tests;
    `ALLOWED_FUNCTIONS` in `packages/core/src/math/math.ts`).
  - **Refused:** matrices, arrays, ranges and index reads (`[1, 2]`, `1:3`, `A[1]`); text; objects; property access
    and method calls; arbitrary precision (`bignumber`, `bigint`, `fraction`); randomness; formatting; the parser and
    symbolic algebra.
  - **Unit spellings:** `min` and `sec` are function names, so write minutes as `minute` and seconds as `s` or
    `second`.
  - **Results:** shown with fourteen significant digits, in plain digits while the rounded value is below 10^15 (`1e15`
    is shown as `1e+15`, and so is `999999999999999`, which rounds to it). Refused with `too-large`: a unit of more than
    32 factors (`cm * cm` keeps two factors, so repeated products grow), units with more than 100,000 factors in total
    made by one evaluation, a result of more than 10,000 characters, and an evaluation that makes more than 10 million
    function calls.
  - **Combinatorics:** `combinations`, `combinationsWithRep` and `permutations` give `Infinity` at once for a result
    of at least 1,024 factors that are each at least 2 (or of 171 or more distinct factors for `permutations`), where
    mathjs would loop once per factor, for hours, and could end with `NaN`. Arguments that mathjs's algorithm cannot
    count, a number above 2^53 or a product whose ends add up to more than 2^31, are refused with `too-large`. A
    result that overflows on the way to a value that would fit (`combinations(1000, 500)` or `combinations(1e6, 1023)`)
    is `NaN`, as in mathjs: any calculation whose intermediate result overflows can end as `NaN`, whichever function it
    is. `isPrime(Infinity)` is `false`, and `zeta` of a complex number whose imaginary part is at least 80, or that has
    a `NaN` part, is `NaN + NaNi` at once, which is what mathjs's series gives for a large part after a time that grows
    with that part.
  - **Nesting:** refused with `too-deep`, at the same point in the browser, through the API and in the CLI:
    - more than 24 brackets open at once;
    - an expression of more than 250 levels, for example a sum of 251 terms written with `+` (`sum(1, 2, …)` takes a
      long list in one level);
    - more than 4,000 levels of nesting open at once while it runs, which is what ends a recursion. A number or a
      name weighs 1, any other part 4 plus 1 per operand, and each call of a user function in progress adds 14, 1
      per parameter and the heaviest path through its body. `and`, `or`, `&` and `|` weigh four times as much, and
      so do their operands.
      `f(n) = n > 0 ? f(n - 1) : 0` can go 113 calls deep and a recursive factorial 97; a recursion without an end
      is refused at once.
  - **Other errors:** every other error, including undefined names and input without a statement (only spaces,
    `;` or a `#` comment), is `invalid-expression`, with a fixed message that does not quote the expression. So is a
    stack overflow that happens in spite of the nesting limits, in an engine with a much smaller stack than the ones
    measured (Chrome's worker and Node).
  - **Time:** an expression that runs long, such as a recursion of slow primality tests, is stopped after 5 seconds in
    the browser and through the API. The CLI has no time limit: such an expression runs until it ends or is
    interrupted (Ctrl-C).
- **Markdown to HTML:** at most 20,000 characters, and two bounds, because the parser (micromark) pads and repeats: a
  table is padded to the width of its header, and a definition's address and title are written again at every use. A
  text is refused with `table-too-large` when its number of lines times (the most `|` characters in one line plus 1) is
  above 50,000 (a table of 12 columns and 300 rows is about 4,000). It is refused with `too-many-references` when the
  number of `[` characters in the text times the length of its longest link reference definition, as the parser reads
  it (the label, address and title, over as many lines as they take), is above 1,000,000 (a README with 60 definitions
  of 100 characters and 450 brackets is 45,000; a changelog of 80 versions about 15,000). The table bound is counted
  on the text, the reference bound on the parser's own list of definitions, so neither depends on how a text looks. A
  result above 16 Mi characters is refused with `output-too-large`; the largest result accepted in the measurements
  was 8.9 million characters (a destination of ideographic spaces, which are written as nine characters each, used as
  an image just under the reference bound). The time is not bounded by the cap: the parser takes time that grows with
  the square of the input or worse for deeply nested quotes and lists, and the slowest accepted text found (`- `
  repeated 9,999 times and one line of text) took 7.5 to 9.8 seconds. The web app and the server stop a call after 5
  seconds (the server runs it in its worker pool, so other requests are not held up); the command line has no time
  limit. The two bounds were measured against micromark 4.0.3 and micromark-extension-gfm 3.0.0, which are pinned: a
  test fails when either changes and says to re-measure first, and Dependabot proposes them on their own. Raw HTML in
  the Markdown is written as escaped text, never as markup, and a link or image with a protocol other than http, https,
  irc, ircs, mailto or xmpp gets an empty address. The result is HTML source shown as text; there is no preview.
- **Meta tags:** the address and the image must start with `http://` or `https://` (any case) followed by a host that
  does not begin with `/` or a backslash, parse as a URL and hold no Unicode white space and no control character, so
  that the URL written is the URL checked; anything else is refused with `invalid-url`. They are written as typed. A
  line break inside any other value becomes a space, so that a tag stays on one line, and control characters other than
  a tab are dropped.
- **Colour converter:** at most 100 characters. The text is trimmed and read as a CSS colour by culori 4.0.2: a name,
  hex of 3, 4, 6 or 8 digits, `rgb()`, `hsl()`, `hwb()`, `lab()`, `lch()`, `oklab()`, `oklch()` or `color()`. It
  refuses `currentcolor`, a system colour, `color-mix()`, relative colour syntax, `calc()` and a number too large to
  hold, all with `invalid-color`. A colour outside sRGB is clamped into it channel by channel (not gamut-mapped), and
  every output is computed from the clamped colour.
- **QR code generator:** SVG only (a quiet zone of four modules is added), made by uqr 0.1.3. The text takes 1 to 2,953
  characters, and whether it fits is decided by its UTF-8 bytes and the error correction level (L, M, Q or H, M unless
  chosen): a text that does not fit is refused with `too-long`, and the largest, 2,953 plain letters at level L, gives
  an SVG of about 310 kB. The colours are `#rrggbb` only (`invalid-color` otherwise). The text is neither in the URL
  nor stored. The Wi-Fi mode takes a network name of 1 to 32 characters and at most 32 bytes in UTF-8
  (`ssid-too-long`), a password of up to 63 characters (needed unless the network is `nopass`: `missing-password`;
  for WPA at least 8 characters, as WPA and WPA2 require: `password-too-short`), and WPA, WEP or `nopass`; it can
  mark the network hidden. The payload escapes `\`, `;`, `,`, `:` and `"` with a backslash, and a name or password
  made only of hex digits is put in quotes, because phones read bare hex as bytes. The Wi-Fi mode is a secret mode: it
  stores nothing and puts nothing in the URL.
- **Key codes:** runs on the page only and has no HTTP API route or CLI command (`tooly keycode watch` refuses with
  `browser-only`). It shows the `key`, `code`, location, modifiers and repeat flag of the last key pressed, and the
  deprecated `keyCode` labelled as legacy; an input method composition key shows as it comes (`Process`, 229). Keys
  typed into a text field, the site search included, are not shown. The page never cancels a key, so Tab and browser
  shortcuts keep working. The last key is announced to screen readers once per press, not once per auto-repeat event.
  Nothing is stored or put in the URL.
- **Screen and system info:** runs on the page only and has no HTTP API route or CLI command. It lists what this
  browser reports: screen and window size, pixel ratio, orientation, user agent, language, platform, processor count,
  memory, touch points, cookie and online state, and time zone. A value the browser does not offer shows a dash. The
  values are read again when the window is resized or the screen orientation changes. Nothing is sent, stored or put
  in the URL.
- **Emoji picker:** runs on the page only and has no HTTP API route or CLI command (`tooly emoji search` refuses with
  `browser-only`). It lists the 1,914 emoji of the Unicode emoji data in `unicode-emoji-json` 0.9.0 (without skin tone
  variants) under their nine groups, and a click copies one to the clipboard and names its code points. The search box
  takes at most 100 characters; every word must occur in an emoji's name. The data is a chunk of its own, loaded when
  the page opens; no other page fetches it. Group names and labels are translated, the emoji names are English. The
  glyphs come from the system's emoji font. Nothing is stored or put in the URL.
- **Benchmark builder:** runs on the page only and has no HTTP API route or CLI command (`tooly benchmark build`
  refuses with `browser-only`). Up to 20 named suites (names of 60 characters, an optional unit of 20) each take at
  most 10,000 characters of values, separated by spaces, commas, semicolons or line breaks. A value is a plain
  decimal with an optional minus sign and fraction and at most 1e16 in size; anything else (an exponent, `Infinity`,
  hex, a thousands separator, a larger number) is ignored and counted next to its field. Suites without values are
  left out; the rest are sorted by mean with the lowest first (equal means keep their input order), with the sample
  variance (Welford's method) and the ratio to the lowest mean, which is a dash when the lowest mean is not above
  zero. The two exports (a Markdown table and a bullet list) keep English headings. In them line breaks and tabs in a
  name or unit become spaces, and `|` and `\` are escaped; other Markdown or HTML characters in a name are left as
  typed. Nothing is stored or put in the URL.
- **Rich-text editor:** runs on the page only and has no HTTP API route or CLI command (`tooly rich-text edit` refuses
  with `browser-only`). Tiptap 3.35.0 (on ProseMirror) with the starter kit minus links and underline: paragraphs,
  headings 1 to 3, bullet and numbered lists, quotes, code blocks, rules, and bold, italic, strike and inline code.
  The HTML below the editor is what `getHTML()` returns, shown as text with copy and download (`rich-text.html`); it
  stops updating above 200,000 characters (while it is stopped, the HTML is produced once typing pauses). Pasting
  keeps the text and drops all formatting: a paste inserts only the clipboard's plain text, one paragraph per line
  (several line breaks in a row count as one; in a code block the lines stay lines), Markdown-looking text such as
  `**a**` stays literal (the Markdown-like shortcuts still format while typing), a drop from outside inserts only its
  plain text, a dropped file or a clipboard with only HTML inserts nothing, and HTML is never read. The document holds
  at most 25,000 characters of text (UTF-16 units: an emoji counts as two, a line break inside a paragraph or a code
  block as one, a break between paragraphs as none) and 800 paragraphs, headings, code blocks and rules, and nests
  lists and quotes at most 10 levels deep (a list inside a list item, or a quote, is one level more). A change that
  would go beyond any of the three (typing, Enter, Tab, a paste or a drop, a command, undo or redo) is not made and the
  page says so; deleting, formatting and un-nesting always work. A paste is counted in one pass before it is split
  into lines, so a clipboard of megabytes is refused at once (one of more than 1,000,000 characters before any
  counting). An IME composition that ends past the text limit keeps the part the browser had already committed.
  Moving a selection by dragging inside the editor works. Tab is not bound to indentation outside lists; inside a
  list it nests an item, and Escape moves focus from the text to the toolbar.
  Nothing is stored or put in the URL. The editor is a chunk of its own that only this page loads.
- **Camera recorder:** runs on the page only and has no HTTP API route or CLI command (`tooly camera record` refuses
  with `browser-only`). It needs a secure page (HTTPS or localhost); on plain HTTP the browser offers no camera and the
  page says so. Nothing is requested until "Start camera" is pressed, and the microphone only when "Record sound" is
  ticked. A recording stops by itself after ten minutes, or earlier when it holds 500 MB in memory. The format is
  whatever the browser records: WebM in Chrome and Firefox, MP4 in Safari; a photo is a PNG of the current frame.
  "Stop camera" stops every track, so the camera light goes off, and ends a recording in progress; the photo and the
  clip stay on the page, playable and downloadable, until a new one replaces them or the page is left. Nothing is
  uploaded, stored or put in the URL, and the chosen device is not remembered. The server's `Permissions-Policy` header
  (`camera=(self), microphone=(self)`) already allows the page itself to use camera and microphone; a deployment that
  overrides that header must allow the same, or the browser refuses the camera.
- **Chmod calculator:** the nine read, write and execute bits only; setuid, setgid and the sticky bit are not covered.
- **Docker run to Compose:** at most 10,000 characters. The command is `docker run`, `docker container run`,
  `docker create` or `docker container create`, optionally after `sudo`; anything else is `not-docker-run`. Options come
  before the image and everything after it is the `command`. Words are split like a POSIX shell (single and double
  quotes, backslash escapes, a backslash-newline continues the line) but nothing is expanded: `$VAR`, `$(cmd)`,
  backticks, `~` and globs stay literal text. Compose interpolates `$VAR` in its own files, so a `$` the shell would
  have kept literal (inside single quotes, or after a backslash) is written as `$$`, and one the shell would have
  expanded (bare, or inside double quotes) is written as typed and left to Compose's interpolation, which is close to
  what the shell would have done; `$(cmd)` is not run. Outside a volume, a `$(...)` or `$((...))` in an environment
  value (`-e N=$((1+2))`) or in the container command (`sh -c "echo $(date +%s)"`) is written as typed: Compose does
  not run it either, and rejects it as an invalid interpolation or reads part of it as a variable. Write the value out,
  or write `$$` in the Compose file where the container's own shell should run it. `$'...'` (ANSI-C quoting) is
  refused with `invalid-command`.
  An unquoted `#` that starts a word begins a comment up to the end of
  the line, as in a shell. An unquoted `&&`, `||`, `|` or `;` would start another command, so it is refused with
  `shell-operator`; quoted or after a backslash it is part of a word. A newline outside quotes separates words. The
  options read are `--name`, `-h`/`--hostname`, `-u`/`--user`, `-w`/`--workdir`, `--entrypoint`,
  `-p`/`--publish`, `--expose`, `-v`/`--volume`, `--tmpfs`, `-e`/`--env`, `--env-file`, `-l`/`--label`,
  `--network`/`--net`, `--add-host`, `--dns`, `--link`, `--restart`, `-i`, `-t`, `--privileged`, `--read-only`,
  `--init`, `--cap-add`, `--cap-drop`, `--device`, `--security-opt`, `--sysctl`, `--ulimit`, `-m`/`--memory`, `--cpus`,
  `--shm-size`, `--pid`, `--ipc`, `--platform`, `--pull`, `--log-driver` and `--log-opt`; `-d` is dropped. Not read are,
  among others, `--mount`, `--gpus`, `-P`/`--publish-all`, `--health-*`, `--label-file`, `--cpu-*`, `--memory-*` other
  than `-m`, `--volumes-from`, `--stop-signal`, `--stop-timeout`, `--group-add`, `--dns-search`, `--ip`, `--mac-address`
  and `--userns`. An option outside the table written without `=` is refused with `unknown-option`, because the tool
  cannot know whether the next word is its value; write it as `--name=value` and it is skipped and listed in
  `ignored`, as is `--rm`. A value a typed option cannot use (`--cpus abc`, `--ulimit` without a number, an empty
  value) is skipped and named the same way. A short option that takes a value must be the last of a combined group
  (`-dp 80:80`), and its value is the next word (`-p80:80` and `-p=80:80` are `unknown-option` or `missing-value`).
  A volume source that is a legal volume name (a letter or digit, then letters, digits, `_`, `.` or `-`) is declared
  as a named volume; any other source (a path, `$PWD/x`, `${HOME}/x`) is written as a bind mount and left to Compose.
  In a volume, `$(pwd)` and `` `pwd` `` become `${PWD}`; any other command substitution, and a cmd.exe variable such
  as `%cd%`, cannot be written for Compose, so that volume is skipped and named in `ignored`. Only a substitution the
  shell would run counts: a literal `` `pwd` `` (quoted or escaped) in the same word as a live `$(pwd)` stays as typed.
  An unquoted `$(...)`, `$((...))`, `${...}` or backtick expression that holds whitespace (`$( pwd )`,
  `$(dirname $0)`, `${VAR:-a b}`) is one shell word that the tool cannot express and is refused with `invalid-command`,
  as is one that is never closed (`$(x` at the end) and an unquoted, unescaped parenthesis outside such an expression;
  quote them. Without whitespace, a `;`, `|` or `&&` inside an expression is refused with `shell-operator` like any
  other. A `$` that the shell keeps as text (`"$"`, a trailing `$`) is written as `$$` for Compose. A `--network`
  that is not `host`, `none`, `bridge` or `container:` is declared `external`. A service is named after `--name`,
  else after the last path segment of the image, other characters becoming `-`.
  The text is written with YAML 1.1 quoting rules, so values such as `yes`, `no`, `on`, `1:30` and `2001-01-01` are
  quoted. A `--network` mode and a named network replace each other, the last one given wins, as in Docker. Global
  options before `run` (`docker --context x run ...`) give `not-docker-run`; `--` and an image that starts with `-`
  are not supported; the service name falls back to `app` when nothing usable is left of the name or image; an
  unquoted `#` that starts a word drops the rest of the line. A UNC or Windows drive path as a volume source is a
  path, not a named volume. Compose to `docker run` is not offered.
- **Output size:** a result above 16 Mi characters (`MAX_WRITTEN_LENGTH` in `packages/core/src/format/limits.ts`) is
  refused with `output-too-large`. Format Studio estimates the size from the parsed document and refuses before it
  writes anything. The regex tester counts the text of its matches as it collects them and stops there. The SQL formatter and the text
  diff build their result first and check it afterwards. The JSON
  diff counts what its change list would hold while it walks the documents and stops there. The NATO codec checks the
  length as it spells the text.
- **Old URLs:** locale-prefixed old URLs such as `/de/json-prettify` need the tooly server, which redirects them. A
  static-only host serves the unprefixed old URLs (`/json-prettify`) only.

## Layout

- `packages/core` - pure tool logic, no DOM, network, clock or randomness.
- `packages/tools` - tool definitions and registry shared by every front end.

More packages (CLI, server, web app) are added as the project grows.

## Documentation

- [Configuration](docs/configuration.md) - every environment variable, limits, reverse-proxy and auth-proxy examples.
- [HTTP API](docs/api.md) - routes, authentication, errors, rate limits and the CLI equivalents.
- [Security model](docs/security-model.md) - what runs where, the CSP, netguard, logging, supply chain.
- [Container image](docs/docker.md) - build, run, compose, read-only and rootless operation, health check.
- [Adding a tool](docs/adding-a-tool.md) - `pnpm new-tool` and the contributor workflow.
- [Security policy](SECURITY.md) - how to report a vulnerability.

## Third-party data

- Two notice files list the third-party software tooly ships, each with its licence text and `NOTICE` file, from the
  same generator (`scripts/lib/licenses/`): `THIRD_PARTY_LICENSES.txt` at the root of the web build (`apps/web/dist/`,
  linked from every page's footer) covers what the static site serves to browsers, the packages of every client and
  worker chunk plus Astro's inline scripts and the Tailwind and daisyUI stylesheet; `THIRD_PARTY_LICENSES.txt` of the
  server build (`apps/server/dist/`, `/app/THIRD_PARTY_LICENSES.txt` in the image) covers the server bundle, piscina
  and the vendored Scalar viewer. Both builds fail on a disallowed licence or a package without licence text, and the
  web build check fails when a library of the build is missing from its notice.
- The 20 FIGlet fonts of the ASCII art tool ship in the `figlet` package. Its MIT licence covers figlet's code, not the
  font files, which come from many authors and carry their own headers. tooly bundles them unchanged as data modules,
  loaded one at a time, so each font's header travels with it. Fourteen headers (Standard, Slant, Big, Small, Block,
  Bubble, Digital, Doom, Ghost, Lean, Mini, Script, Shadow and Speed) give permission to modify the font as long as
  the modifier's name is placed on a comment line. Six state no terms: ANSI Shadow (its author is given as "?"),
  Banner and Star Wars (both say only that the author is not responsible for use of the font), Graffiti, Isometric1
  and Larry 3D (which says it was "stolen liberally" from another font). None of the 20 grants redistribution in so
  many words. Whether all of them stay in tooly is an open decision.
- The MAC address vendor table is an extract (prefix and organisation name) of the registries of the IEEE Registration
  Authority, taken from the `oui-data` package (BSD-2-Clause, by silverwind). Its licence is part of both
  `THIRD_PARTY_LICENSES.txt` files.
- The names of the emoji picker are Unicode's emoji data, which `unicode-emoji-json` (MIT) repackages.
- The numbering data of the phone number parser (countries, number types, formats) comes with `libphonenumber-js`
  (MIT) and derives from Google's libphonenumber, which is under the Apache License 2.0. The Apache text, from the
  package's own `LICENSE.Apache`, is a section of both `THIRD_PARTY_LICENSES.txt` files.

- Licence entries of this milestone's libraries, each in both `THIRD_PARTY_LICENSES.txt` files:
  - `javascript-natural-sort` 0.7.1 and `seedrandom` 3.0.5 (both dependencies of mathjs) and `email-normalizer` 1.0.0
    declare MIT in their `package.json` but ship no licence file. Each has a fallback entry in
    `scripts/lib/licenses/licenseFallbacks.ts` that supplies the MIT text with the copyright line from the package's
    author field (for `seedrandom`, from its README and source, which state it).
  - `ibantools` 4.5.4 declares `MIT or MPL-2.0`, which is not an SPDX expression, and its `LICENSE` file is the single
    line "MIT OR MPL-2.0". The owner approved taking it under MIT: an exception in `scripts/license-exceptions.json`
    and one exact election in the notice builds (`scripts/lib/licenses/licenseElections.ts`, for this package,
    this version and this declared string only), which carries the text of the package's `LICENSE.MIT`.
  - mathjs is Apache-2.0: its `NOTICE` file is carried in the notice with its licence text, as section 4(d) requires.
  - `email-normalizer` declares the TypeScript compiler as a dependency and never imports it. It is installed (about
    23 MB) but is in no bundle: the web build check and the server's built test fail when a diagnostic of the
    compiler's parser is found in any chunk or in the server bundle.

## Licence

MIT, see [LICENSE](LICENSE).
