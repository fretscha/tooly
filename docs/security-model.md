# Security model

This page says what runs where, what leaves the browser, which headers the server sends, and which rules a
contributor has to follow so the model keeps holding. To report a vulnerability, see [SECURITY.md](../SECURITY.md).

## What runs where

```
 Browser                              Server (one Node.js process)
 +--------------------------+         +--------------------------------------------------+
 | Web app (static files)   |  GET    | Static files, config.json                        |
 |                          | ------> |                                                  |
 | Browser tools            |         |                                                  |
 |  - run in a Web Worker   |         |                                                  |
 |    (one per tool)        |         |                                                  |
 |  - input never leaves    |         |                                                  |
 |    the page              |         |                                                  |
 |                          |  POST   | /internal/tools/...   (server tools, same-origin)|
 | Server tools (UI)        | ------> | /api/v1/<tool>/<mode> (API, bearer token)       |
 |                          |         |    |                                             |
 +--------------------------+         |    +-- light modes: run in the main thread       |
                                      |    +-- heavy modes ---> Worker pool (threads)    |
 curl / scripts  --- POST ----------> |                                                  |
                                      |  Server tools that need the network:             |
 CLI (runs the tools itself,          |    DNS lookup --> configured resolvers           |
 no server involved)                  |    anything that connects to a user-supplied     |
                                      |    host --> netguard (public addresses only)     |
                                      +--------------------------------------------------+
```

- **Browser tools** (`runsOn: 'browser'`) are the default. The code is in the web bundle and runs in a Web Worker of the
  page (one per tool, stopped after 5 seconds). The text, files and keys you enter are never sent anywhere. The web app makes no
  third-party requests: no CDN, no fonts, no analytics, no scripts from elsewhere.
- **Server tools** (`runsOn: 'server'`) need something a browser cannot do (today: DNS lookups). They exist only if
  the operator sets `SERVER_TOOLS=true`. The UI marks them with a "Runs on the server" badge and says that the input
  is sent. Their UI posts to `/internal/tools/<tool>/<mode>` on the same origin.
- **The HTTP API** (`API_ENABLED=true`) is a way to run modes on the server. Every API call sends its input to the
  server, including browser-tool modes: calling `/api/v1/jwt/sign` sends the key to the server. Use the web UI, or
  the CLI, when a value must not leave your machine.
- **The CLI** runs the same tool code inside the `tooly` process on your machine. It does not talk to a server. Only
  the DNS lookup makes network requests, to the resolvers in `DNS_SERVERS`.

## Compression

Only static files and the vendored API-docs bundle are compressed. The handlers for those two apply it themselves;
there is no app-wide compression middleware, so API, `/internal`, `/config.json`, `/healthz` and error responses
never carry a `Content-Encoding`. Compressing a response that mixes a secret with attacker-chosen input would open a
BREACH-style side channel; static files contain neither.

## Content Security Policy

The static pages carry their policy in a `<meta http-equiv="content-security-policy">` tag that the build writes, so
it is identical whatever serves the files. This is the policy of the home page as built (the `sha256-` values are the
hashes of the page's inline scripts and styles; they change with the build):

```text
default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self';
connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self';
script-src 'self' 'sha256-...' ...; style-src 'self' 'sha256-...'
```

`media-src 'self' blob:` exists for the camera page, which plays back the clip it has just recorded: the clip is a
`blob:` URL the page itself makes from the recorder's output, so nothing from another origin can be played.

There is no `unsafe-inline` and no `unsafe-eval` for scripts or styles, and `connect-src 'self'` means the page can
only talk to its own server. The build fails if a page lacks this policy (`apps/web/scripts/check-build.ts`).

A meta tag cannot express `frame-ancestors`, so every response from the server (pages, API, errors) also carries:

```text
Content-Security-Policy: frame-ancestors 'none'
X-Frame-Options: DENY
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Resource-Policy: same-origin
Permissions-Policy: camera=(self), microphone=(self), geolocation=()
```

There is no HSTS header: TLS ends at the reverse proxy, which owns that policy.

Two responses have their own, stricter policy:

- **`/api/docs`** (the interactive API reference) is served with
  `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`.
  The page uses a vendored copy of Scalar. Scalar injects one `<style>` element at run time, which is the only reason
  `style-src` allows `'unsafe-inline'` here; scripts stay limited to this origin. Everything in Scalar that would
  contact a third party (telemetry, hosted fonts, its proxy, its AI agent) is switched off.
- **Binary results** (a decoded file) are sent as `Content-Disposition: attachment` with
  `default-src 'none'; sandbox; frame-ancestors 'none'` and `nosniff`, so attacker-chosen bytes can never render or
  run in the application's origin.

**Known report on `/api/docs`.** The vendored Scalar bundle contains a feature probe of the zod library,
`try { Function('') } catch {}`. Because the policy has no `unsafe-eval`, a browser reports exactly one
`script-src` violation for "eval" each time the docs page loads. The probe is caught and zod falls back to a path
without eval, so nothing breaks. We accept this instead of patching the vendored file, and an end-to-end test
(`tests/e2e/specs/api.spec.ts`) pins that this is the only violation. It does not affect any other page.

## Server-side network access (netguard)

A server tool that connects to a host chosen by the caller can be abused to reach the server's own network (SSRF).
`apps/server/src/netguard/` is the only sanctioned way to make such a connection. The rules:

- **Only public addresses are allowed.** Everything else is refused: loopback, private ranges (10/8, 172.16/12,
  192.168/16), link-local, carrier-grade NAT (100.64/10), documentation and benchmarking ranges, `0.0.0.0/8`,
  multicast, broadcast and reserved space; for IPv6, anything outside `2000::/3`, plus unique-local, link-local,
  Teredo and the deprecated IPv4-compatible form. Addresses that wrap an IPv4 address (IPv4-mapped, NAT64, 6to4,
  ISATAP) are judged by the IPv4 address inside. Unusual spellings such as `127.1`, `0x7f.0.0.1` or a zone id are
  rejected, not interpreted.
- **A name is allowed only if every address it resolves to is public.** One private answer fails the whole lookup
  with `BlockedAddressError`.
- **The socket connects to an address that was checked.** The guarded lookup returns the vetted addresses, so the
  name is never resolved a second time and a DNS-rebinding answer cannot swap in a private address between check and
  connect. IP-literal hosts are classified before Node sees them, because Node does not call `lookup` for literals.
- Error messages do not reveal which internal address a name resolved to.

A new server tool that opens connections MUST use `guardedNetConnect`, `guardedTlsConnect` or
`guardedConnectOptions` from `apps/server/src/netguard/lookup.ts`, and MUST NOT call `fetch`, `net.connect`,
`tls.connect` or `http.request` on a caller-supplied host directly. Review rejects a pull request that does.

No tool in Milestone 1 connects to a host the caller names: the DNS lookup tool only asks the resolvers the operator
configured in `DNS_SERVERS`. The guard exists, is tested, and is ready for the first tool that needs it.

## Access control for server-side calls

- **API.** Bearer tokens compared as SHA-256 digests in constant time, a failed-attempt throttle, and per-token rate
  limits (see [configuration.md](configuration.md)). `API_AUTH=none` removes authentication and is meant for a
  deployment behind an authenticating proxy.
- **Web UI server tools** have no token. A browser request to `/internal/tools/...` must be same-origin
  (`Sec-Fetch-Site` and `Origin` are checked) and must be `application/json`, which a cross-site form cannot send
  without a CORS preflight that the server never approves. Against DNS rebinding, set `ALLOWED_HOSTS`.
- **Limits.** Request body size, result size, call time, request rate and concurrent heavy calls are all bounded.
  They are per process; see "Limits are per process" in [configuration.md](configuration.md). The call time limit
  can stop only a `heavy` mode, which runs in the worker pool; a mode that runs on the server's main thread can only be
  abandoned, so its input limits keep it short: a server test (`apps/server/src/test/inlineBudget.test.ts`) runs every
  such mode with its costliest accepted input and fails above 1 second.

## Logging: no bodies, no secrets

The server writes one JSON line per request and one per tool call, with timestamps. A request line holds the request
id, method, path (without the query string, which can carry user data), status and duration. A tool-call line holds
request id, tool, mode, outcome, duration and whether the mode is heavy. The code never logs request or response
bodies, tokens or keys. As a second line of defence the logger redacts the fields `req.headers.authorization`,
`req.headers.cookie`, `authorization`, `token` and `key` (`logger.ts`).

Unexpected errors raised while a tool runs are sanitised before they are logged: the error name, at most 200
characters of message and stack frames only, because third-party libraries sometimes quote their input in error
messages. For secret modes the message is dropped entirely. Other unexpected errors (outside a tool call) are
logged by the global error handler with their full message and stack; those come from the server's own code, not
from tool input. The client gets fixed text for every unexpected failure; an error's message and stack never leave
the process. The request id is returned in the `X-Request-Id` header so a report can be matched to a log line.

## Secret modes

A mode marked `secret: true` handles credentials such as signing keys, passphrases, passwords, one-time-password secrets,
recovery phrases and bearer tokens. A manifest test (`packages/tools/src/manifests.test.ts`) fails when a mode of the
`crypto` category takes a `password`, `passphrase`, `key`, `secret`, `mnemonic` or `token`, or returns a `privateKey`,
`token`, `secret` or `mnemonic`, without being marked. All three JWT modes are secret, decode included: a JWT is usually
a live bearer credential even when it is only being read, so no JWT tab writes anything to the URL or to browser
storage, not even which tab is open. The platform then guarantees:

- Responses carry `Cache-Control: no-store` (also on errors).
- The mode cannot declare `urlFields` or `persistFields`; registry validation rejects a manifest that tries. So its
  inputs and outputs are never written to the page URL (which ends up in history and logs) or to browser storage.
- The web UI does not restore such a mode from storage or the URL.
- Log lines for failures drop the error message.

## Personal-data fields

An IBAN, an email address and a phone number identify a person or an account, but they are not credentials, so the
`iban`, `email-normalize` and `phone` modes are not secret: their responses do not get the `no-store` header of secret
modes, and a failure is logged like any other (sanitised, and never with the request body, see above). Their
personal-data fields (`iban`, the email addresses, the phone `number`) are in neither `urlFields` nor `persistFields`,
so the web UI never writes them to the page URL or to browser storage; the phone parser keeps only its default country.
A comment in each schema states the rule, and an e2e test (`tests/e2e/specs/secrets.spec.ts`) types such values into
each page and checks the URL and browser storage after the settings are written.

The web and DevOps tools of the same kind follow the rule. `basic-auth` and `qr/wifi` are secret modes (the header and
the Wi-Fi password are credentials). The URL parser, the safelink decoder, the text of the QR code, the Markdown and the
`docker run` command can hold credentials, tokens or private notes, so their text fields are in neither `urlFields` nor
`persistFields`; the QR text mode remembers only its error correction level and colours. The same e2e test checks them,
and the Basic-auth test also looks for the Base64 token the tool displays: it is allowed inside the result element
only, and is looked for everywhere else (URL, storage, history state, attributes and the rest of the page's markup),
and everywhere after a reload.

## Markdown to HTML

The `markdown` tool turns Markdown into HTML source that the page shows as text; nothing renders it. micromark is
called without `allowDangerousHtml` and without `allowDangerousProtocol`: raw HTML in the input comes out as escaped
text, and a link or image whose protocol is not http, https, irc, ircs, mailto or xmpp gets an empty address. Tests
fail if either option is switched on. Two bounds keep the output and the worker's memory in proportion to the input,
because GFM pads each table row to the width of its header and a link reference definition's destination and title are
written again at every use, so 20,000 characters could write over 200 million characters and end a worker with its
heap, and once in twenty runs the server process with it. `table-too-large` bounds lines times the most pipes in a
line (50,000), counted on the text before parsing. `too-many-references` bounds `[` characters times the longest link
reference definition (1,000,000), and the length comes from micromark's own `definition` tokens, checked between
parsing and writing: an earlier version scanned the text for the end of a definition and was bypassed with characters
that JavaScript treats as blank and micromark does not (U+3000, a no-break space). Parsing alone was measured on 283
shapes to be linear in memory (at most 6 events per input character, about 57 MB of old generation after parsing, no
failure at a 64 MB heap). The result is checked against `MAX_WRITTEN_LENGTH` after writing; the largest accepted
result in the measurements was 8.9 million characters. The bounds rest on one release of micromark and of
micromark-extension-gfm: both are pinned, `packages/core/src/markdown/markdownVersion.test.ts` fails on any other
version and lists what to re-measure, and Dependabot proposes them in pull requests of their own. Time is bounded only
by the 5 second limit of the browser worker and of the server's worker pool (the slowest accepted text found, `- `
repeated 9,999 times and one line of text, took 7.5 to 9.8 seconds); the command line has no limit.

## Rich-text editor

The `rich-text` tool is the one place where the page lets a person edit formatted content, and it runs a third-party
UI library (Tiptap on ProseMirror) on the main thread under the policy above, which has no `unsafe-inline` and no
`unsafe-eval`. The editor reads no HTML from outside. A paste inserts the clipboard's `text/plain` flavour only, and a
drop from outside the editor inserts its `text/plain` only; a dropped file, or a clipboard that holds nothing but
`text/html`, inserts nothing. The HTML flavour is never read, never parsed, and never handed to ProseMirror, so no
parser, schema or hook ever sees it. That closes the whole class of paste problems at once, and it replaced an earlier
design that parsed the HTML and bounded it. That design was measured in a browser and could not be made safe:
Chrome's HTML parser is quadratic in the number of tags once nesting passes its cap of 512 (200,000 tags took 83 s),
it creates elements that have no tag in the input (formatting elements reopened after each paragraph make about
k x m elements from k + m tags), template contents are parsed twice, and every check made on the string was
bypassed by a shape the browser reads differently. Plain text has none of these costs.

How the text goes in: the editor's `paste` and `drop` handlers run before ProseMirror's own (`handleDOMEvents`; the
`handlePaste` and `handleDrop` props run only after the clipboard has been parsed), prevent the browser's default, read
`text/plain`, and call `view.pasteText`, ProseMirror's own plain-text path. It builds one paragraph per line from DOM
nodes it creates (several line breaks in a row count as one, so blank lines are not kept), one text node in a code
block, and goes through undo like typed text. Text that looks like markup (`<b>x</b>`) is inserted as that text, and
so is text that looks like Markdown (`**a**`, `` `a` ``): the editor is created with `enablePasteRules: false`,
because Tiptap's mark paste rules ran on
every match of a paste and cost time and memory with the square of the matches (4,000 `` `a` `` runs, 16 KB, took 6 s
and 435 MB; 50,000 crashed the renderer). The input rules that format while typing (`**a**`, `# `, `- `) stay: they run
on one typed character at a time. Pasted text is inserted as the text it is, and the HTML source below the editor shows it
escaped. A drag that starts inside the editor (a selection moved by the mouse) is left to ProseMirror: it carries a
slice of the document and no HTML. Copying out of the editor still writes HTML to the clipboard; pasting it back keeps
the text only.

What the editor accepts is what its schema keeps (paragraphs, headings, lists, quotes, code, rules, line breaks, and the
bold, italic, strike and code marks), and the page uses neither `{@html}` nor `innerHTML`: the HTML source is
`editor.getHTML()` in a read-only text field. The link and underline extensions of the starter kit are switched off and
no image extension is installed. `editor.css` is a stylesheet of the page, and the editor is created with
`injectCSS: false`, so Tiptap writes no `<style>` element; ProseMirror's own inline styles are set through the CSSOM
(`element.style.x = ...`), which the policy allows. Nothing is stored and nothing goes to the URL.

The document has a cap, not each paste, with three measures. Text: at most 25,000 UTF-16 units (an emoji outside the
Basic Multilingual Plane counts as two, a line break inside a paragraph or a code block as one, the break between two
paragraphs as none). Blocks: at most 800, counting paragraphs, headings, code blocks and rules (lists, list items and
quotes are not counted: each holds at least one paragraph of its own). Nesting: at most 10 levels, where the level of
a block is the number of lists (bulleted or numbered) and quotes around it; a list item is not counted, since it sits
in a list. A top-level paragraph is at level 0, an item of a top-level list at 1, an item of a list inside that item at
2, and a quote inside that at 3. Every change of the document is a ProseMirror transaction, and a plugin's
`filterTransaction` sees each one before it is applied: typing, Enter, Tab and Shift+Tab, a paste or drop, a toolbar
command, an input rule such as `> ` or `- `, undo and redo, a drag inside the editor (moved or copied). A transaction
that takes a measure above its cap and makes it larger is dropped whole (a paste is never inserted in part), and the
page says so in its polite live region: every refused paste, but a refused keystroke (or Tab) only when its message is
not already shown, so typing at the cap is announced once. A transaction that makes no measure larger (deleting,
formatting, un-nesting, moving the selection) always passes, so a full document can still be edited. A dropped
keystroke leaves the character the browser had already put on the page; ProseMirror redraws that part from its
unchanged document. An input rule refused at the nesting cap leaves the characters typed as text. An IME composition
is not refused as a whole: ProseMirror reads it as the browser commits it, so a composition that ends past the text
cap keeps what was committed before the cap was reached; refusing a composition the input method is still showing
would fight the browser's own handling, which is a risk to IME input for everyone, so it is left so.

A paste is counted before ProseMirror splits it into lines, in one pass over the string that copies nothing and stops
once past the cap: outside a code block line breaks add no text; in a code block CR LF and a lone CR each become one
line feed. Text the document could not hold is refused at once, so a clipboard of megabytes costs a few milliseconds
(10 MB of letters: 1 ms). Before any of that, a paste or a drop of more than 1,000,000 raw characters is refused
without counting: bare line breaks add no text, so they passed the count, and ProseMirror's `pasteText` then threw
"Maximum call stack size exceeded" (uncaught, with no message) at 10 MB (seen in the e2e browser before
the limit existed). Exactly 1,000,000 line breaks, the largest accepted size, are taken: consecutive breaks make one
paragraph break, so the document holds two blocks and no text, and the page answered in 32 to 38 ms. That is the
weakest input of its size. The heaviest one that passes both checks is `'a\n'` repeated 25,000 times (50,000 raw
characters, 25,000 counted): ProseMirror builds 25,000 paragraphs, about 31 times the block cap, and the document
cap then refuses the paste whole, with its message and the document unchanged; the page answered in 71 ms. The
counting reads ProseMirror's own sizes (a textblock's content size is its text plus its line breaks) and remembers the
measures of each unchanged list or quote, so a keystroke costs the filter about 16 µs at 800 blocks and 10 levels;
`doc.textContent` would copy the whole text on each one.

Why these numbers: an earlier limit of 100,000 characters per paste did not bound the page. One long line of
alternating right-to-left and left-to-right letters (`'אb'.repeat(50000)`) took 6.7 s to answer a click and 9.9 s per
keystroke afterwards, the time being in Chrome's `Selection.collapse` when ProseMirror places the caret in a long
mixed-direction line; select-all and Bold over 50,001 one-letter paragraphs crashed the renderer; repeated pastes grew
the document past any per-paste limit. Nesting had no bound: lists nested about 650 levels deep by keyboard overflowed
the browser's stack in ProseMirror's view update and left the editor throwing on every key (on this machine, a view
given 700 levels at once overflows, 600 does not). Turning every item of a list into a heading or a code block takes
each item out of every list and quote around it, at a cost that grows with the square of the items and with their
depth: 1,500 items 50 levels deep took 8 s, 1,500 items 1 level deep 1.4 s, 1,000 items 10 levels deep 1.2 s, 800 items
10 levels deep 0.8 s; that is what sets 800 blocks and 10 levels. Measured in the e2e browser (chrome-headless-shell
152) to an answered click, at the caps:

| Shape (at the caps where it applies) | Paste | One keystroke after |
| --- | --- | --- |
| one line of `'אb'` / `'اb'` / `'\u200Fb'` | 0.58 / 0.60 / 0.53 s | 0.75 / 0.75 / 0.68 s |
| the same line at 30,000 and 50,000 units (for comparison) | 0.78 s, 1.80 s | 1.03 s, 2.58 s |
| one line of `*` | 0.05 s | 0.54 s |
| select-all, then each of the 13 formatting commands, 800 items 10 levels deep in one list | | at most 0.82 s |
| the same, 800 paragraphs each in its own chain of 10 quotes (8,000 wrapper nodes) | | 3.4 to 4.3 s; undo up to 5.5 s |
| select-all, then Heading or Code block, all three caps at once with mixed-direction text | | 1.0 to 1.3 s |
| typing, Enter, Tab, Shift+Tab, undo, redo at 10 levels and 800 blocks | | at most 0.07 s; `getHTML()` 2 ms |
| undo and redo of the largest accepted paste | | undo at most 0.13 s, redo at most 0.59 s |
| Enter at the end of a full document | | 0.31 s at most |

In short: ordinary documents at the caps answer within about a second. A document built from many separately nested
quotes can take several seconds for a whole-document command, because the block cap does not count wrapper nodes; the
page recovers and nothing is lost. Counting wrapper nodes toward the block cap would close this and is left to a
decision on the editor's limits.

The HTML source below the editor stops updating above 200,000 characters of HTML and says so once. That size is still
reachable within the cap (25,000 ampersands with every other one in bold, italic and strike make 537,507 characters of
HTML), so while the source is stopped the editor produces the HTML only once typing has paused for half a second,
instead of on every keystroke.

End-to-end tests (`tests/e2e/specs/richText.spec.ts`, payloads in `tests/e2e/support/hostilePastes.ts` and
`freezePayloads.ts`) paste and drop every payload of two adversarial reviews, 29 hostile and 67 freeze and
amplification shapes, as `text/html` with and without a plain-text flavour: each returns at once, `window.__ran` stays
undefined, no request leaves the origin, there is no CSP report, and the editor holds only the plain text.

## Crypto tools

The eight crypto tools (`hash`, `token`, `password-hash`, `key-pair`, `encrypt`, `bip39`, `otp`, `password-strength`)
follow the rules of secret modes above and these:

- **Where each runs.** Every mode runs in the Web Worker of the page, so a password, passphrase, key or phrase you
  type is not sent anywhere. Through the HTTP API, the heavy modes (`hash` digest and HMAC, `password-hash`, `key-pair`,
  `encrypt` and `password-strength`) run in the server's worker pool; the other modes (`token`, `bip39`, `otp`) run in
  the server's main thread. The CLI runs all of them in the `tooly` process. Every mode is `secret` except the `hash`
  digest.
- **Where randomness comes from.** Salts, IVs, tokens, OTP secrets and mnemonic entropy come from the injected
  `randomBytes`, which is `crypto.getRandomValues` of the environment (the page's worker, the server's threads or the
  CLI's Node). RSA key generation is the one exception: it calls WebCrypto `generateKey` itself. Tests replace the
  source with a seeded generator that is never used outside tests. Nothing uses `Math.random()`.
- **Where each primitive comes from.** The tools are glue (encoding, framing, validation); no primitive is written
  here. No WebAssembly is used, so the CSP needs no `wasm-unsafe-eval`.

  - `hash`: MD5, SHA-1, SHA-2, SHA-3, RIPEMD-160 and HMAC from `@noble/hashes`.
  - `password-hash`: bcrypt from `bcryptjs`; the salt is built from the injected random bytes.
  - `key-pair`: RSA generation and SPKI and PKCS#8 export from WebCrypto (`subtle.generateKey`, `subtle.exportKey`).
  - `encrypt`: `TLY1` (PBKDF2-HMAC-SHA256 and AES-256-GCM) from WebCrypto. The legacy reader decrypts AES-256-CBC with
    WebCrypto and derives the key with MD5 from `@noble/hashes`.
  - `bip39`: word lists, checksum and entropy conversion from `@scure/bip39`; generated entropy is the injected random
    bytes.
  - `otp`: TOTP from `otpauth`. Its HMAC comes from `@noble/hashes` in the browser and from `node:crypto` under Node
    (the API and the CLI), because the package's `node` export uses Node's own module; new secrets are the injected
    random bytes.
  - `password-strength`: `@zxcvbn-ts/core`, `language-common` and `language-en`.
  - `token`: no primitive; rejection sampling over the injected random bytes, so the alphabet is drawn without modulo
    bias.

- **API and CLI calls hand the secret over.** A call to `/api/v1/password-hash/hash`, `/api/v1/encrypt/encrypt` or any
  other mode sends the password, passphrase or key to the server; the response carries it back (a generated private
  key, token or mnemonic) with `Cache-Control: no-store`. With the CLI, an argument is stored in the shell history and
  visible in the process list of the machine. Use the web UI when a value must not leave your machine or your history.
  The server does not log request bodies, and for a failing secret mode it logs no error message at all.
- **Limits.** bcrypt costs above 14 are refused (also inside a hash being verified, before any work), a password is at
  most 72 bytes, a passphrase at most 1,024 characters. These bound the work one call can cause.

### Encrypt and decrypt: the `TLY1` format and the legacy reader

The `encrypt` tool writes one Base64 string (standard alphabet, padded) with this layout:

```
"TLY1" (4 bytes) | salt (16) | iv (12) | AES-256-GCM ciphertext | tag (16)
key = PBKDF2-HMAC-SHA256(UTF-8 passphrase, salt, 600,000 iterations, 32 bytes)
additional authenticated data = the 4 magic bytes
salt and iv = 16 and 12 random bytes from the injected source, in that order
```

The `TLY1` path is all WebCrypto; the iteration count is a constant that no input can change. Decrypt also reads the
OpenSSL `Salted__` format (salt 8 bytes, AES-256-CBC with PKCS#7, key and IV from MD5 as
`openssl enc -aes-256-cbc -md md5 -a` derives and writes them) and reports which format it read. The input must be
Base64 (`-a`). Current OpenSSL defaults to `-md sha256`, whose output this tool cannot read. That format is read-only
and unauthenticated. Any failure after the header was recognised (wrong passphrase, changed bytes, bad padding, text
that is not UTF-8) is the same `decrypt-failed` error, so the answer does not tell an attacker which part was wrong.

## Network and text tools

The nine tools of Milestone 2C (`ip`, `random-port`, `mac`, `text-transform`, `lines`, `text-stats`, `lorem`,
`ascii-art`, `regex`) run in the Web Worker of the page like every browser tool, send nothing anywhere, and make no
request except for their own bundled data (below), always to the site's own origin. The CLI and the API run them in
the `tooly` process and the server, as for the other tools. Through the HTTP API five of their modes are `heavy` and
run in the server's worker pool: `lines` convert, `text-stats` count, `text-transform` case, `ascii-art` draw and
`regex` test; the others run on the server's main thread. Randomness (`random-port`, `ip` ULA, `mac` generate,
`lorem`) comes from the injected `randomBytes`, never from `Math.random()`.

- **Runaway patterns (regex tester).** A JavaScript regular expression can backtrack for exponential time, and no
  check of the pattern text finds every such pattern. The tester therefore never runs a pattern on the page's own
  thread or in the server's main thread. In the browser it runs in the tool's Web Worker, which is terminated after 5
  seconds with a `timeout` error. Through the HTTP API the `test` mode is `heavy`, so it runs in the server's worker
  pool, which terminates the thread when `CALL_TIMEOUT_MS` (5 seconds by default, see
  [configuration.md](configuration.md)) runs out and answers 503 `timeout`. The CLI applies no time limit to a
  pattern or to ASCII art: it runs them in the user's own process, which the user can interrupt (Ctrl-C). The pattern
  is at most 1,000 characters and the text at most 100,000. The result is bounded as the pattern runs: at most 1,000
  matches, and the characters of the matches and groups are counted before each match is copied, so a pattern whose groups repeat the whole text fails with `output-too-large` instead of
  filling memory. An invalid pattern is reported with a fixed message that does not quote it.
- **Word wrapping (ASCII art).** The FIGlet library's line wrapping costs far more than linear time in the length of
  a word (a run without a space or a line break): one word of 500 characters took about 30 seconds. A word is
  therefore at most 50 characters and a longer one is refused with `word-too-long`, which keeps the costliest
  accepted text near 0.4 seconds. Through the HTTP API the `draw` mode is `heavy`, so it runs in the worker pool under
  `CALL_TIMEOUT_MS` and never on the server's main thread.
- **Bundled data sets.** Four tools carry data that would otherwise need a network call. The vendor table and the
  fonts are separate static files of the build, loaded with a dynamic `import()` of a literal path only when a mode
  needs them; the slug tables are part of the text transform's worker chunk, and the numbering metadata part of the
  phone parser's. All of it is fetched from the site's own origin, so `connect-src 'self'` and `script-src 'self'`
  hold unchanged and no call leaves the origin.
  - **MAC vendor table.** A prefix and organisation name extract of the IEEE registries from the `oui-data` package
    (BSD-2-Clause), cut by `packages/core/scripts/generate-oui.ts` (`pnpm --filter @tooly/core oui:write`) into the
    committed `packages/core/src/mac/oui.generated.ts`. Only the vendor lookup loads it (about 550 KiB gzip). It is
    not refreshed at run time. The server build adds the package's licence to `THIRD_PARTY_LICENSES.txt` by hand,
    because the extract is committed source and the licence plugin cannot see it (`apps/server/tsdown.config.ts`).
  - **FIGlet fonts.** The 20 fonts ship in the `figlet` package and are loaded one at a time, only when the ASCII art
    tool draws with that font. The package's own font loaders fetch over the network and are never called. figlet's
    MIT licence covers its code, not the font files: each keeps its original header, bundled unchanged. Fourteen
    headers allow modification as long as the modifier's name is placed on a comment line; six (ANSI Shadow, Banner,
    Graffiti, Isometric1, Larry 3D and Star Wars) state no terms; none grants redistribution in so many words. Whether
    all of them stay is an open decision (see "Third-party data" in the README).
  - **Slug transliteration.** The character tables of `@sindresorhus/slugify` are part of the text transform's own
    worker chunk, not a separate download.
  - **Phone numbering metadata.** The `max` metadata set of `libphonenumber-js` (countries, number types, formats),
    the only set that tells number types apart. It is part of the phone parser's own chunk (about 50 KB gzip with the
    parser), not a separate download, and is as old as the pinned release: it is not refreshed at run time. It derives
    from Google's libphonenumber under the Apache License 2.0, whose text the server build adds to
    `THIRD_PARTY_LICENSES.txt` (see "Third-party data" in the README). The IBAN country table of `ibantools` and the
    phrases of `cronstrue` are smaller data of the same kind, inside their tools' chunks.
- **Text limits.** Every string and number of these tools is bounded in its schema. Every writer whose output is not
  bounded by a small multiple of its input limit checks its length against `MAX_WRITTEN_LENGTH`
  (`output-too-large`): `lines`, `lorem` and `ascii-art` before building it, `regex` as it collects the matches. The
  others (case styles, slug, numeronym and obfuscate) check nothing: their input limits bound the output. At those
  limits slug writes at most about 200,000 characters (one character can become 18) and all case styles together
  about 1.6 million. User-visible lengths are counted in grapheme clusters with `Intl.Segmenter` and the fixed locale
  `en`, so a limit never splits a surrogate pair or a cluster.

## Math evaluator: an expression language

The math evaluator runs a program written by the user in the expression language of mathjs. It runs in the page's
Web Worker, in the server's worker pool (the `evaluate` mode is `heavy`) and in the CLI. mathjs compiles expressions
to closures, never with `eval` or `new Function` (the built chunk contains neither), so the page's CSP holds unchanged.

- **Scalar-only, by construction.** Two earlier designs tried to compute how much memory each mathjs function would
  allocate from its arguments, and reviews found expressions under 50 characters that escaped the estimates and
  killed a worker or the whole process. The tool therefore accepts only expressions whose every value is a double, a
  complex number, a unit or a boolean. Numbers, complex numbers and booleans take constant memory. A unit does not:
  mathjs appends both operands' factors when it multiplies or divides units, so `x = x * x` doubles it. A product of
  units is therefore refused with `too-large` before it is built when its operands have more than 32 factors
  together, and every other result is checked against the same cap. No value an expression can hold has more than 32
  factors; inside one call mathjs builds at most twice that (`variance` squares its arguments).
- **Budgets that do not depend on what mathjs allocates.** Capping single values was not enough: a recursion 3,000
  calls deep that handed 30 capped units to each call filled a server thread's heap. Three counters bound an evaluation
  as a whole, whatever its shape.
  - **Calls:** at most 10 million calls of allowed functions. That turns a runaway recursion into a quick
    `too-large` on every surface.
  - **Unit factors:** the factors of every unit that a call returns are added up, at most 100,000 per evaluation
    (about 6 MB of units, alive or not). Above that: `too-large`.
  - **Nesting:** at most 4,000 levels open at once, counting the levels of the statement being evaluated and, for every
    call of a user function in progress, the levels of its body. A leaf weighs 1 and any other node 4 plus 1 per
    operand; a call adds 14 and 1 per parameter. A short-circuit operator weighs four times its level, and its operands
    four times their plain weight, because mathjs compiles them anew inside every call. Above that: `too-deep`. mathjs
    creates a user function in one place, which the evaluator wraps, so every call is counted, mutual recursion and a
    redefined function included.
- **What can be alive at a time.** A value is a scalar, and a scalar refers to no other value. A user function is never
  a value: it is defined by a statement of its own, at the top level, and called by its name. A definition anywhere else
  (in a function body, among a call's arguments, in a conditional, in brackets, as an assignment's value) is refused by
  the tree check, and at run time a call of a user function takes and returns scalars only and an assignment stores a
  scalar only, all with `function-disabled`. Before this rule a function made inside a call captured that call's
  arguments, and handing such functions down a recursion kept every finished call alive: 548 characters held 254 MB.
  With it, a value is held only by an open level of nesting (an operand or a parameter, each counted in the 4,000), by a
  name of the scope or by a statement's result (at most 1,000 together, from the length of the input), or for the length
  of one call by the allowed function working on it. A function's name read as a statement (`f(x) = x^2; f`) shows its
  signature and holds nothing. Nothing outlives an evaluation: used heap after a collection did not grow over
  120,000 evaluations that defined functions, made units and ended in every refusal code. mathjs keeps one cache
  on this path, of at most 100 unit names.
- **The same answer on every surface.** The stack an engine has differs: without a cap, the same recursion gave a
  result in a server thread and a stack overflow in the browser or the CLI. Three limits end an expression with
  `too-deep` before the smallest stack measured, a module worker of Chrome on its first evaluation. Each limit keeps a
  different kind of nesting safe:
  - the 4,000 levels above, for a recursion and for the operands of a short-circuit. Measured in these levels, such
    an expression overflows Chrome's worker between 16,700 and 63,000 levels depending on its shape (the smallest
    is a short-circuit over one operand 832 levels deep), 4.2 times above the cap; every shape tried still passed
    with the cap at 16,000. Node's main thread holds about twice as much.
  - at most 250 levels in the parsed expression, function bodies included, for a tree that is only deep (mathjs
    compiles a tree by recursion). The weights above do not keep such a tree safe: a chain of 835 negations, no
    recursion and no short-circuit, overflowed Chrome's worker at about 4,200 weighted levels. The tree cap does:
    Chrome's worker overflowed above 832 tree levels, a margin of about 3.3 times (the other two limits have more);
  - at most 24 brackets open at once, counted in the text before mathjs parses it (the parser takes more stack for a
    bracket than for any other nesting; Chrome's worker overflowed above 112, 4.7 times the cap).

  A stack overflow that still happens, in an engine with a much smaller stack, is reported as `invalid-expression`.
- **An allowlist, checked before anything runs.** The expression is parsed by mathjs. Then every node of the tree is
  checked against lists in `packages/core/src/math/math.ts` before the tree is compiled.
  - **Node types:** the allowed ones are named one by one: constants, symbols, operators and comparisons,
    parentheses, calls, assignments, user function definitions (as top-level statements only), blocks and
    conditionals. Any other type is refused,
    including one a later mathjs adds.
  - **Constants:** numbers and booleans only.
  - **Calls:** only of a function named by a plain symbol, so every method call and property read is refused.
  - **Assignments:** only to a plain name.
  - **Collections:** array literals, ranges, index reads and objects are refused.
  - **Names:** a name that belongs to mathjs may be called only if it is on the function list, and read only if it is
    a constant whose value is a number, a boolean, a complex number or a unit.

  Each function on the list was read in the mathjs source. It takes and returns scalars only, allocates nothing sized by
  an argument's magnitude, and keeps no state between calls (units aside, which the factor cap bounds). Every allowed
  function is wrapped: the call is counted, a function as an argument is refused (including one that a variadic function
  such as `sum` collects among its arguments), and the result must be a scalar. The four short-circuit functions (`and`,
  `or`, `bitAnd`, `bitOr`, also as the operators `and`, `or`, `&`, `|`) receive their operands unevaluated from mathjs
  and evaluate them themselves; they are wrapped too, take two operands only, and refuse a function as the value of
  every operand they evaluate. An operand they skip, as in `true or g`, is never evaluated and has no value to refuse. A
  user may name a variable or a function after an allowed name: this only shadows it in the evaluation's own scope, and
  the definition is itself checked.
- **The second line.** The final result must be scalars or user functions, and every call's result a scalar.
  Anything else is thrown as an internal error, so the tool fails closed if the allowlist ever lets a collection
  through. The result text is counted as it is written and refused above 10,000 characters.
- **A fresh scope.** Each evaluation gets a new, empty `Map` as its scope: no variable or function survives into the
  next one, and a `Map` has no prototype chain to reach through.
- **Time.** Some allowed mathjs functions loop as long as an argument's value says. Those with a cheap answer are
  bounded before mathjs runs (`packages/core/src/math/combinatorics.ts`): `combinations`, `combinationsWithRep` and
  `permutations` return `Infinity` at once when the result must overflow a double, and refuse with `too-large` the
  arguments their algorithm cannot count (above 2^53, or a product past 2^31, which mathjs halves with a 32-bit
  shift and then never finishes); `isPrime(Infinity)` is `false` instead of a loop without end; `zeta` of a complex
  number with an imaginary part of 80 or more is the `NaN + NaNi` that mathjs's series gives there, at once instead
  of after a time that grows with the square of that part. Other arguments go to mathjs unchanged. What stays only
  slow, such as a recursion of primality tests near 2^53 (about 2 seconds a test), is stopped by the browser after
  5 seconds and by the API's worker pool after `CALL_TIMEOUT_MS`, as for the regex tester. The CLI has no time limit.
- **mathjs is pinned on purpose.** Everything above was read in, and measured against, mathjs 15.2.0: the function
  list, the two private compilers the evaluator wraps, the short-circuit protocol and the loops of the bounded
  functions. A test (`packages/core/src/math/mathjsVersion.test.ts`) fails on any other installed version, and
  Dependabot proposes mathjs in a pull request of its own, outside the grouped minor and patch updates. A bump needs
  the list and the wrapped methods re-read against the new source and the stack, memory and time measurements
  re-run before the test's version changes.
- **Messages.** mathjs's error messages quote the expression, so none is passed on. Every failure caused by the
  expression is one of four codes with a fixed message. An error in the evaluator's own code is not disguised as
  one: it is thrown as an internal error, which the server logs without the input.

## PDF signature checker: a hostile file

The `pdf-signature` tool reads a file the user did not write and may have been sent by an attacker, in the page's Web
Worker, in the server's worker pool (the `check` mode is `heavy`) and in the CLI. Everything in it is treated as
hostile input: every offset and length it declares, the signature data and the certificates inside it. The tool never
builds the PDF's object tree, follows no cross-reference table and decompresses nothing.

- **The reader** (`packages/core/src/pdfsig/byteRange.ts`) makes one forward pass over the raw bytes for the token
  `/ByteRange`; it converts no part of the file to a string and runs no regular expression over it. Every byte it
  reads goes through one reader that counts it, and the look-around for the dictionary's `/SubFilter` has a fixed
  allowance per match (`MAX_DICT_SCAN_BYTES`), so no layout of brackets and hex strings can make the scan cost more
  than that per match. The four numbers of a range are read digit by digit, so no number above 2^53 - 1 is formed,
  and each is checked against the file length before any byte is read through it; ranges that start anywhere but 0,
  overlap, are out of order, end past the file, or do not contain their own `/ByteRange` token are `bad-range` and
  are not read. The signature data is taken only from the gap between the two ranges, which must hold exactly one hex
  string; its size is checked before anything is allocated (`unsupported` with detail `contents-too-large` above
  262,144 bytes after decoding).
  A gap that overlaps an earlier one without being identical to it is refused unread (`bad-contents`), so the gaps
  that are decoded are disjoint and cost at most the file length together. The file is at most 10,485,760 bytes and
  holds at most 25 `/ByteRange` entries (`file-too-large`, `too-many-signatures`): these three are the only errors of
  a run; everything else is a result.
- **The parse of the signature data** is bounded by asn1js's own parser, counted in the units it reads: at most 5,000
  nodes and 100 levels of nesting per blob (`MAX_CMS_NODES`, `MAX_CMS_DEPTH` in `packages/core/src/pdfsig/limits.ts`).
  A blob that reaches either limit is `unsupported` with detail `too-complex` (asn1js reports its limits by their own
  error texts, which the code compares and the tests reach), so a large but ordinary signature is not called broken.
  An OID counts as one node however many arcs it has, and asn1js builds one object per arc, so the node limit does not
  bound a blob that is one long OID (about 0.29 seconds and 110 MB each); the tool therefore lets the parser read at
  most 1,048,576 bytes of signature data per call over the distinct gaps (`MAX_PARSED_CMS_BYTES`; a gap that entries
  share counts once). A gap is parsed only when its whole blob fits in what is left of that budget; one that does not
  fit is not parsed, its entries are `unsupported` with detail `too-complex`, and it uses up nothing, so a smaller
  later signature is still read. The first gap is always parsed (one blob is at most 262,144 bytes). The fit is
  checked against the blob's whole length, which the parser can never read past; what is charged afterwards is what
  the parse read, so the zero padding behind an indefinite-length blob is not charged. A real file meets the budget
  only when its distinct signatures carry more than 1 MiB of signature data together (about four at the 262,144-byte
  size limit).
  Within a blob, its size is not used as an estimate of its cost. pkijs is handed the SignedData without its
  certificate and revocation-list sets, and the code never reads the pkijs getters that would parse parts again
  (`Extension.parsedValue`, `PublicKeyInfo.parsedKey`); the only further parses (a subject key identifier per
  certificate, the signer's RSA key, the signer's ECDSA signature value and its certificate's signature value) allow
  one, three, three and three nodes. They decode separate parts of the charged bytes that the main parse leaves as
  opaque contents, and they run once per gap, never per entry (as does WebCrypto's import of the signer's key), so all
  asn1js parsing in a call stays within twice the budget; the budget itself bounds the main parse. At most 100
  certificates are read per signature. Entries that share a gap share its signature data, which is parsed, and whose
  certificate rows, names, key and prepared signature value are built, once per call; only the digest of the signed
  bytes and the WebCrypto verification run per entry. Every string the result takes
  from the file is at most 1,024 characters (`MAX_NAME_CHARS`, then `…`): a name, a serial number's hex, the dotted
  OID of an unknown digest, signature algorithm or curve. The strings the tool writes stop at that bound (pkijs itself
  still converts every OID it reads in full while it parses); the other strings are fixed words, dates of 20
  characters, a fingerprint of 64 and a `/SubFilter` of at most 255. Times are read from
  their own bytes (only the UTC forms with seconds and `Z`), so the answer does not depend on the machine's time zone,
  and the verdict never depends on the current date. pkijs is never given a way to fetch anything: no OCSP, no CRL,
  no AIA, and the tool makes no network request on any surface.
- **Library exceptions are contained per signature.** Whatever asn1js, pkijs or WebCrypto throws while one signature
  is checked (a `RangeError` from deep recursion included) ends that signature only, as `malformed` with detail
  `bad-cms`; the next signature is still checked, the run does not fail and the worker does not crash. A library's
  error text is never passed on, and the tool's own messages never contain file content.
- **Measured worst cases** at the limits, in Node 26 on the development machine with the worker pool's 256 MB heap
  limit (peak old generation), for 25 entries: a 10 MiB file whose entries share an intact signature with 100
  certificates took 0.18 seconds and 10 MB; a hostile file that makes the signer search compute many subject key
  identifiers 0.17 seconds; 25 distinct signatures of 100 certificates each, every name cut at the bound, 0.7 to 1.0
  seconds and 20 MB (with the parse budget 9 of them are parsed, 0.33 seconds and 16 MB); a 527 kB file of 25 entries
  sharing a 240 kB signature whose certificate name is 86,000 control characters 0.03 seconds and 150 kB of result
  (before the name bound: 3.6 seconds and 32 MB); 25 entries sharing a signature whose signer certificate has a
  255,000-byte serial 0.03 seconds and 67 kB (before the bound on serials: 25.5 MB); 25 entries sharing a signature
  whose two algorithm OIDs have 125,000 arcs each 0.3 seconds, 110 MB at the peak and 67 kB (before the bound on OIDs:
  12.5 MB). The costliest parse is now 19 distinct signatures of 262,141 bytes, each one digest OID of 261,530 arcs,
  in a 10 MB file: 0.95 to 1.01 seconds and 112 MB, of which four are parsed and fifteen are `too-complex` (2.7 to 2.8
  seconds with a 2 MiB budget, 5.7 seconds without one, past the time limit). All are inside the 5 second limit of the
  browser worker and of `CALL_TIMEOUT_MS`. The largest result at the limits comes from 25 entries that share one
  signature of 100 certificates, with every subject, issuer and serial and both algorithm OIDs over the bound: 0.07
  seconds, 10 MB, and 8,084,790 characters of strings, which is what the server's output cap (`MAX_OUTPUT_BYTES`,
  8 MiB = 8,388,608 by default) counts: it stays under the cap, by about 300,000 characters (3.6 %). (25 distinct such
  signatures now stop at the parse budget: 5 or 6 parsed, at most 1.9 million characters, 0.25 seconds.) Since every
  string is bounded, no input can give much more (2,500 certificate rows of at most 3,185 characters and 25 signature
  rows of about 5,200: about 8.09 million). As JSON the same result is 10.1 MB (names of control characters, written
  `\01`) to 13.5 MB (names of backslashes): JSON escaping doubles every backslash, and the cap counts characters, not
  JSON bytes. The browser and the CLI have no cap and show it as it is. These are Node figures on the development
  machine; a browser's own figures can differ.
- **Privacy.** The file is in neither `urlFields` nor `persistFields`, so the web UI never writes it, or anything read
  from it, to the page URL or to browser storage. An e2e test (`tests/e2e/specs/secrets.spec.ts`) checks the signer's
  name of the example: allowed inside the result element, nowhere else, and nowhere after a reload.
- **What the result does not mean.** "Intact" says the covered bytes are unchanged and the signature matches them
  under the key of the certificate that came with it; it is not a trust decision (no chain to a trusted root, no eIDAS
  trusted list, no revocation check, no timestamp check). The headline `all-intact` also needs one of the signatures to
  cover the whole file; when every signature is intact but bytes follow the last one, the headline is
  `intact-then-changed`, so a file extended after signing is never summarised as all intact. An entry the tool does
  not check (`unsupported`) gives `not-all-checked` unless another entry failed (`problems`): the tool does not call
  such a file unchanged. The page, the README and this document say so.

## Supply chain

- **Release-age gate.** The repository uses pnpm 11, whose default `minimumReleaseAge` of one day refuses package
  versions published less than 24 hours ago, which gives the registry time to pull malicious releases. The
  repository does not override it, and nobody should add `minimumReleaseAgeExclude`.
- **Exact versions.** `pnpm-lock.yaml` is committed and fixes every version, including transitive ones, and every
  dependency in every `package.json` is pinned to an exact version (`pnpm pins:check` fails on a range). A new
  dependency is pinned exactly. Install with `pnpm install --frozen-lockfile` where the result must be reproducible.
- **Licences.** Every dependency needs an MIT-compatible licence: MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0,
  0BSD, CC0-1.0, BlueOak-1.0.0 or Unlicense; `pnpm licenses:check` enforces it in CI over every workspace's
  production dependencies. Prefer a maintained package over code of our own, and ask before adding one.
- **Vendored API reference.** Scalar is not installed as a dependency tree. A single built file lives in
  `apps/server/vendor/scalar/`, with its licence and a notice file listing the licences embedded in it.
  `VENDORED.json` records the package and version, the tarball integrity, the publication time, the upstream source
  commit and the SHA-256 of the file; with the API enabled, the server checks that hash at start-up and refuses to run
  with a file that does not match. `pnpm vendor:scalar` is the only way the file is meant to change.
- **The pipeline.** Actions are pinned by commit SHA, downloaded tools by version and checksum, the token is read-only
  and never persisted, and pull requests cannot write the dependency cache; see [ci.md](ci.md).
- **No runtime third-party code.** The web app loads nothing from other origins, and lint forbids `fetch`, XHR,
  WebSocket, EventSource and `sendBeacon` in tool code; only the shared server-call helper may talk to the server.

## Clean-room rule

The code, tests and text of this project are our own. Never open, copy or paraphrase the source, tests, documentation
or translations of it-tools; only tool slugs may be reused. See [CONTRIBUTING.md](../CONTRIBUTING.md).
