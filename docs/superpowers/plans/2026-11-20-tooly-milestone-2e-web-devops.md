# tooly Milestone 2E Implementation Plan: Web, DevOps and the web build's licence notices

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reach parity for the Web and DevOps categories (twenty tools, twenty-one old slugs), ship a third-party notice with the static web build, and close what the 2D final review parked.

**Architecture:** As before: a pure function in `packages/core/src/<area>/`, a `schema.ts` + `tool.ts` manifest in `packages/tools`, and the generic form UI. Three additions to the shared UI: an output field shown as an image (`ui.imageField`, for QR codes and SVG placeholders), a shared reference-sheet component (regex, HTTP status codes, git), and six browser-only tools built on the stopwatch pattern (`api: false`, custom UI, no core code). The web build writes its own third-party notice from the modules it bundled.

**Tech Stack:** unchanged, plus `bowser`, `mime-db`, `micromark`, `micromark-extension-gfm`, `uqr`, `culori` (core) and `unicode-emoji-json`, `@tiptap/core`, `@tiptap/starter-kit`, `@tiptap/pm` (web).

**Spec:** `docs/superpowers/specs/2026-11-11-tooly-rewrite-design.md`. Roadmap: `docs/superpowers/plans/2026-11-13-tooly-milestone-2-roadmap.md` (section 2E). How tools are built: `docs/adding-a-tool.md` (read "A tool that only works in the browser" before Tasks 11 to 15).

## Global Constraints

- **Clean-room, MIT.** Never open, copy or paraphrase it-tools source, tests or translations. Only its URL slugs may be reused. Reference content (HTTP status descriptions, the git cheat sheet) is written from scratch from the RFCs and git's own manual; do not copy text from MDN, Wikipedia or any other site.
- **Parity only.** Nothing from the spec's "Additions from issues" column (HTML to Markdown, QR reading, barcodes, WPA3, image conversion, compose to run, Kubernetes, umask, folder tree) unless a task names it.
- **Dependencies:** licences MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, 0BSD, CC0-1.0, BlueOak-1.0.0 or Unlicense. Exact pins of the newest version pnpm's 1-day release-age gate accepts. Never add `minimumReleaseAgeExclude`. Deny dependency build scripts. Check each library's current docs (context7, or the installed source) before using its API. `pnpm pins:check` and `pnpm licenses:check` must pass. **The owner approved the libraries each task names and nothing else** (2026-11-20). **No licence exception and no fallback entry is approved in this plan:** if a named library or one of its dependencies needs one, or a task seems to need another library, stop and ask.
- **No runtime network from browser-side code.** The CSP stays as it is, with **one owner-approved change** (2026-11-20): Task 15 adds `media-src 'self' blob:`. Never weaken the CSP, auth or netguard in any other way.
- **Core code is pure:** no DOM, no `Date.now()`, no `new Date()` without an argument, no `Math.random()`. The main thread of the web app never imports values from `@tooly/core`.
- **One answer everywhere.** The browser, the API and the CLI give the same output for the same input; locale-dependent APIs get the fixed locale `'en'`.
- **Generated markup is escaped at the point of writing.** Every tool that writes HTML, SVG or YAML from input escapes each value where it is inserted (`&`, `<`, `>`, `"`, `'` for markup), and accepts colours only as `#rrggbb`. The web app shows tool output as text; the only exceptions are an SVG shown through `<img>` (Task 6) and the editor of Task 14. Never `{@html}`, never `innerHTML`.
- **TDD:** failing test first, watch it fail for the right reason, then implement. Expected values in this plan that are a library's exact output were produced with the versions under "Calls made while planning"; if the pinned version disagrees, keep the test's intent, use the real value and list it under Deviations. Never bend the code to a wrong value.
- **Errors:** `ToolError` with a stable kebab-case `code` and the field name; never a bare `Error` for something a user can cause. Messages never contain any part of an input. Library error texts are never passed on.
- **Bounds:** every string and number in an input schema is bounded. A cost that is not linear in the input gets a bound counted in input units. A writer computes its output length before building and refuses above `MAX_WRITTEN_LENGTH` with `output-too-large` (`assertWithinLimit`).
- **Server load:** a mode that is not `heavy` runs on the server's main thread and cannot be interrupted. Every new non-heavy API mode gets a row in `apps/server/src/test/inlineBudget.test.ts` with its costliest accepted input (1 s budget, expected status 200). A mode that can exceed about 100 ms is `heavy: true`.
- **Privacy:** fields that can hold credentials or private text (a URL to parse, a safelink, Basic-auth fields, Wi-Fi fields, QR text, Markdown, a docker command) are in neither `urlFields` nor `persistFields`. Browser-only tools store nothing and put nothing in the URL.
- **Accessibility of custom UIs:** real buttons with labels, state in `aria-pressed`/`aria-disabled`, no keyboard trap, status changes in a polite live region.
- **i18n:** every new message exists in `en.json` and `de.json` with a real German translation; no `[TODO de]` left. Tool descriptions never say where a tool runs.
- **Per task, before commit:** `pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build`; `pnpm openapi:write` when a manifest changed; `pnpm e2e` (the full run, not one spec) when a tool or UI changed. A new library gets a `LIBRARIES` marker in `apps/web/scripts/check-build.ts` (grep the built chunk for it first) and must appear in the web notice of Task 2. A taken-over slug leaves `PENDING_LEGACY_SLUGS` and the pinned pending count in `legacySlugs.test.ts` drops with it (22 at the start of this plan, 1 at the end).
- **Shared files:** never run a file-wide search-and-replace on `apps/web/messages/*.json`, `README.md` or a snapshot; edit only your own tool's lines and read the removed lines of your diff before committing. `rm`, `mv` and `cp` are interactive in this shell: use `command rm` etc. Wrap long commands in `caffeinate -is`. Leave no process running.
- **Tests do not assert wall-clock time** except where a task says so, and then with a bound at least ten times the measured value.
- **Formatting:** Prettier, 120 characters. Comments explain why.
- **Commits:** conventional-commit style, at least one per task, on branch `milestone-2e`. No AI attribution lines (the commit hook rejects them). Never commit `.superpowers/`, `dist/` or Playwright output. Never push.

## Calls made while planning (please check)

Library versions checked on 2026-11-20 (all MIT, every dependency MIT): bowser 2.15.0, mime-db 1.54.0, micromark 4.0.3, micromark-extension-gfm 3.0.0, uqr 0.1.3, culori 4.0.2, unicode-emoji-json 0.9.0, Tiptap 3.34.0 (3.35.0 was published today and is inside the release-age gate).

| Call | Why | Cost if wrong |
|---|---|---|
| Markdown: micromark with the GFM extension (owner's choice), raw HTML and unsafe link protocols refused | markdown-it 15 needs a licence exception for argparse 3 | Raw HTML in Markdown comes out escaped, not passed through |
| Markdown shows the HTML source only: no rendered preview, no print button | A preview means putting generated HTML into the page; the source is what the old slug promises | Users paste the HTML elsewhere to see it |
| `containers` is own code (owner's choice): a shell-word splitter and a table of about 40 `docker run` options | composerize is a 1.9 MB pre-bundled file with inlined dependencies and no licence texts | Options outside the table are not converted; an unknown option without `=` is an error |
| QR codes and placeholders are SVG only; shown through `<img>` with a data URL | Scripts in an SVG never run inside `<img>`; no canvas code | No PNG download |
| Wi-Fi QR: WPA/WPA2, WEP and no password; no WPA2-EAP | The common cases; EAP needs four more fields | Enterprise networks are not covered |
| `user-agent`: the field starts empty | The generic form cannot read the browser; `device-info` shows your own user agent | One more copy and paste than the old page |
| HTTP status names and git commands are English; their descriptions are translated | Reason phrases and commands are fixed by standard; descriptions are prose | About 110 message pairs to maintain |
| `mime` gets a third mode `list` (a filtered table, at most 200 rows) | The old page showed the whole table; two lookups alone are not parity | A long table in the page |
| `meta-tags` offers `website` and `article`, Open Graph plus Twitter card fields (11 fields) | The fields nearly every page uses | The old page's rarer types (book, profile, music, video) are missing |
| `color` clamps to sRGB and writes modern CSS syntax (`rgb(255 136 0)`); CMYK is the naive formula | One gamut for all eight outputs; no colour profile exists in a browser tool | Wide-gamut input loses precision; CMYK is not print-accurate |
| `chmod` is nine checkboxes in the generic form | Parity with the old grid without a custom UI | Less compact than a 3 by 3 grid |
| Emoji: English names only, no skin tones, click copies | The data package has English names; tones are 5 variants per person emoji | German users search in English |
| `benchmark` stores nothing; variance is the sample variance | Browser-only tools store nothing (stopwatch rule) | Suites are lost on reload |
| Camera: recording stops by itself after 10 minutes | Recorded chunks are held in memory | Longer recordings need another tool |
| The web notice lists what the bundler put into the browser files, plus a hand-kept list for assets the bundler does not see (CSS frameworks, icons, fonts, data files) | The module graph is the truth for JavaScript; CSS and assets have no module ids | The hand-kept list can go stale; `check-build` fails when a `LIBRARIES` package is missing |

## Review Focus

Inputs the spec implies and that no existing test covers. Each has a test in the task named.

1. **Markup smuggled through a value** (`"><script>` in a meta-tag field, `</text><script>` as placeholder text, `red" onload="…` as a QR colour, `<script>` and `[x](javascript:…)` in Markdown, pasted `<img onerror>` in the editor). Expected: escaped, refused or dropped; never live markup. → Tasks 6, 7, 8, 14.
2. **docker commands as people paste them** (line continuations, `sudo`, `-it`, `--name=web`, `-e "A=b c"`, an unknown option, no image, an open quote). Expected: the same service as the spelled-out form, or one of five clean errors. → Task 10.
3. **Text that is slow to parse** (50,000 `[`, 30,000 nested `>`, a 1,000-character user agent of repeated `(` or `/`). Expected: measured; `heavy` or a lower cap where needed; the server keeps answering. → Tasks 4, 8.
4. **Hardware that is missing or refused** (no camera, permission denied, plain HTTP, the tab closed while recording). Expected: a message that says which, no exception in the console, every track stopped. → Tasks 11, 15.
5. **URLs that are not the simple case** (repeated query keys, credentials, an IDN host, `mailto:`, a look-alike safelink host). Expected: every repeated key kept in order; `not-a-safelink` for `…outlook.com.evil.example`. → Task 3.

## File Structure

```
scripts/lib/licenses/            Task 2: the notice generator, moved so both builds import it
apps/web/scripts/notices.ts      Task 2: bundled modules → THIRD_PARTY_LICENSES.txt
packages/core/src/
  url/{url.ts,safelink.ts}       parseUrl, decodeSafelink
  auth/basic.ts                  basicAuthHeader
  useragent/useragent.ts         parseUserAgent
  reference/{httpStatus.ts,gitSheet.ts}
  mime/mime.ts                   mimeByExtension, mimeByType, listMime
  svg/{escape.ts,placeholder.ts} escapeMarkup; svgPlaceholder
  qr/qr.ts                       qrSvg, wifiPayload
  markdown/markdown.ts           markdownToHtml
  metatags/metatags.ts           generateMetaTags
  color/color.ts                 convertColor
  chmod/chmod.ts                 chmod
  containers/{words.ts,options.ts,compose.ts}   splitWords; the option table; runToCompose
packages/tools/src/tools/{url,safelink,basic-auth,user-agent,http-status,mime,git-cheat-sheet,svg-placeholder,qr,
  markdown,meta-tags,color,chmod,containers,keycode,device-info,emoji,benchmark,rich-text,camera}/
apps/web/src/components/ReferenceSheet.svelte      Task 5 (from tools/regex/SheetView.svelte)
apps/web/src/tools/{http-status,git-cheat-sheet,keycode,device-info,emoji,benchmark,rich-text,camera}/
```

Every tool is created with `pnpm new-tool <slug> --category web|devops` (plus `--ui custom` where a task says custom UI). Categories: `containers`, `chmod`, `git-cheat-sheet` and `benchmark` are `devops`; the rest are `web`. The generated core folder is renamed to the path above and the export in `packages/core/src/index.ts` updated; browser-only tools delete it.

---

### Task 1: Clean-up parked by the 2D final review

The findings are in `.superpowers/sdd/2026-11-18-tooly-milestone-2d-time-numbers-validate/`: `progress.md` lines 121 to 123 and the triage table at the end of `final-review.md` (rows marked fix-later). Read both first.

**Files:** `packages/core/src/math/{bounds.ts,combinatorics.ts,math.ts}` (+ tests), `packages/core/src/cron/cron.ts`, `packages/core/src/format/yaml*.test.ts`, `packages/core/src/time/datetime.test.ts`, `apps/web/src/components/ResultView.test.ts`, `apps/web/src/tools/stopwatch/*`, `apps/server/src/test/inlineBudget.test.ts`, `tests/e2e/{drivers.ts,specs/secrets.spec.ts,specs/network.spec.ts}`, `packages/cli/src/run.ts`, `README.md`, `docs/{docker.md,adding-a-tool.md}`, messages

- [ ] **Step 1 (math): Write the failing tests, then fix.** `zeta(complex(NaN, 5))` and `zeta(complex(5, NaN))` end (a result or `invalid-expression`; today they never return); the bounds in `combinatorics.ts` run inside `guard()` like every other bound; the `too-large` message also fits a refused argument (one fixed text in both languages). README: the sentence on `NaN` results names the general rule, not one function.
- [ ] **Step 2 (tests the triage asks for), each failing first where it can:** convert still reports `unrepresentable` for the anchored YAML documents of 2D Task 2 (row 5); a wrong RFC 7231 month name and an explicitly chosen `rfc7231`/`objectid` of the wrong shape are `invalid-date` (row 7); a `null` table cell shows a dash (row 8); the cron expression is accepted at 200 characters, refused at 201, and tabs and newlines around it are trimmed (row 11); the cron budget row uses the costliest shape, a 177-character minute list (row 10).
- [ ] **Step 3 (small fixes):** cronstrue failures keep the original error as `cause` (row 12); the stopwatch's Reset is enabled after any start, also one stopped within the same millisecond, and its unit test also checks `location.hash` and `sessionStorage` (rows 15, 16); the broken code span in `docs/adding-a-tool.md` (row 16); the JWT e2e check looks for the payload sentinel on the Sign and Verify tabs again, with one needle list per tab (row 25); the network spec asserts the stopwatch's timer moved (row 26); the duplicated mode-list expression in `packages/cli/src/run.ts` becomes one function (row 26); `docs/docker.md` says which outputs are checked before they are written; every line over 120 characters named in the ledger is wrapped.
- [ ] **Step 4 (row 17): one source for a tool's description.** A test fails when a manifest's `description` differs from the catalogue message `tool_<slug>_description` in English; fix the tools that differ by making the manifest carry the catalogue sentence.
- [ ] **Step 5: Run all checks and `pnpm e2e`. Step 6: Commit** `chore: close the minor findings parked by the 2D review` (one commit per group is fine).

Left parked on purpose (say so in the report, do not fix): the math tree cap's stack margin and the unmeasured Firefox and Safari workers; `isPrime(NaN)`; the CLI time limit and process supervision (owner decisions).

---

### Task 2: Third-party notices for the web build

The static web build serves Apache-2.0 and MIT code with no notice; only the Docker image has `THIRD_PARTY_LICENSES.txt`.

**Files:** move `apps/server/src/build/{licenses.ts,licensePolicy.ts,licenseFallbacks.ts}` and their tests to `scripts/lib/licenses/` (the server build imports them from there); create `apps/web/scripts/notices.ts` (+ test); modify `apps/web/astro.config.ts`, `apps/web/scripts/{check-build.ts,bundleChecks.ts}`, `apps/web/src/layouts/Shell.astro`, messages, `README.md`, `docs/docker.md`

**Interfaces:**
- Produces: `apps/web/dist/THIRD_PARTY_LICENSES.txt`, in the format of the server's file (`renderLicenseFile`), and

```ts
// notices.ts
/** Package name and version for every module id under node_modules; a pnpm path names the package after its last
 *  `node_modules/` segment, with the scope when there is one. */
export function packagesOf(moduleIds: Iterable<string>): Array<{ name: string; dir: string }>;
/** Packages whose code or data reaches the browser without a module id (CSS frameworks, icons, fonts, data files). */
export const ASSET_PACKAGES: readonly string[];
```

- [ ] **Step 1: Move the generator.** No behaviour change: the server's `THIRD_PARTY_LICENSES.txt` is byte-identical before and after (compare the two files and say so in the report).
- [ ] **Step 2: Write the failing tests.** `packagesOf` on ids such as `/repo/node_modules/.pnpm/mathjs@15.2.0/node_modules/mathjs/lib/esm/x.js`, a scoped package, a nested `node_modules`, a workspace file (ignored) and a virtual id starting with `\0` (ignored). `check-build`: fails without the notice file; fails when a package of a `LIBRARIES` entry is not named in it; fails when the file names a package without licence text.
- [ ] **Step 3: Implement.** A Vite plugin in `astro.config.ts` records the module ids of every client and worker chunk (`generateBundle`); after the build (`astro:build:done`) the notice is written from those packages plus `ASSET_PACKAGES`, with the same fallbacks, elections, `NOTICE` files and extra sections (OUI data, phone metadata) the server file uses. To fill `ASSET_PACKAGES`, list every file in `dist/` that is not a script and account for its origin (Tailwind and daisyUI output, the icon set, FIGlet fonts, fonts, the vendored Scalar bundle if it is in `dist/`); put the list with origins in the report. A package that fails the licence policy fails the build, as on the server.
- [ ] **Step 4: Link.** The footer links to `THIRD_PARTY_LICENSES.txt` with a relative URL (it must work under `BASE_PATH`); label "Third-party licences" / "Lizenzen Dritter". An e2e test follows the link under a sub-path and finds `mathjs` and `Apache License` in the text.
- [ ] **Step 5: Docs.** README "Third-party": where the two notice files are and what each covers. If the CLI package also ships third-party code without a notice, say so in the report; do not fix it here.
- [ ] **Step 6: Run all checks and `pnpm e2e`. Step 7: Commit** `feat(web): ship a third-party notice with the static build`.

---

### Task 3: URL parser, safelink decoder, Basic-auth header

**Files:** `pnpm new-tool url`, `safelink`, `basic-auth` (`--category web`); `packages/core/src/url/{url.ts,safelink.ts}`, `packages/core/src/auth/basic.ts` (+ tests), manifests, messages, pending list, `inlineBudget.test.ts`, `tests/e2e/specs/secrets.spec.ts`

**Interfaces:**
- Produces:

```ts
export function parseUrl(text: string): {
  protocol: string; username: string; password: string; hostname: string; port: string; pathname: string;
  search: string; hash: string; origin: string;
  params: Array<{ key: string; value: string }>;   // decoded, in order, repeated keys kept
};
export function decodeSafelink(text: string): string;
export function basicAuthHeader(input: { username: string; password: string }): { header: string; token: string };
```

- `url` mode `parse`: input `{ url: 1..2,000 characters }`. Alias `url-parser`. Error `invalid-url` (field `url`). The parts are what the WHATWG `URL` class returns (so `username` and `password` stay percent-encoded and an IDN host is Punycode).
- `safelink` mode `decode`: input `{ url: 1..8,000 }`, output `{ url }`. Alias `safelink-decoder`. Errors on field `url`: `invalid-url` (not a URL), `not-a-safelink` (the host is not `safelinks.protection.outlook.com` or a subdomain of it, case ignored; or it has no `url` parameter; or that parameter is not itself a URL).
- `basic-auth` mode `generate`: input `{ username ≤ 255 = '', password ≤ 255 = '' }` (`password`: widget `secret`), `secret: true`. Alias `basic-auth-generator`. `token` is Base64 of the UTF-8 bytes of `username:password` (RFC 7617); `header` is `Authorization: Basic <token>`. Errors: `invalid-username` (a colon in `username`), `invalid-characters` (a control character, U+0000 to U+001F or U+007F, in either field; the field is named).
- None of the three modes has `urlFields` or `persistFields`.

- [ ] **Step 1: Write the failing tests**

```ts
test('url', () => {
  expect(parseUrl(' https://user:p%40ss@example.org:8443/a/b?x=1&x=2&y=%C3%A9#frag ')).toEqual({
    protocol: 'https:', username: 'user', password: 'p%40ss', hostname: 'example.org', port: '8443', pathname: '/a/b',
    search: '?x=1&x=2&y=%C3%A9', hash: '#frag', origin: 'https://example.org:8443',
    params: [{ key: 'x', value: '1' }, { key: 'x', value: '2' }, { key: 'y', value: 'é' }],
  });
  expect(parseUrl('HTTP://EXAMPLE.org:80/')).toMatchObject({ protocol: 'http:', hostname: 'example.org', port: '', pathname: '/', params: [] });
  expect(parseUrl('https://bücher.example/').hostname).toBe('xn--bcher-kva.example');
  expect(parseUrl('mailto:a@example.org')).toMatchObject({ hostname: '', pathname: 'a@example.org', origin: 'null' });
  for (const text of ['example.org', 'http://', '//example.org', 'http://exa mple.org', '   '])
    expect(() => parseUrl(text)).toThrow(expect.objectContaining({ code: 'invalid-url', field: 'url' }));
});
test('safelink', () => {
  const wrap = (host: string) => `https://${host}/?url=https%3A%2F%2Fexample.org%2Fpath%3Fa%3D1%26b%3D2&data=05%7C01&sdata=abc&reserved=0`;
  expect(decodeSafelink(wrap('eur01.safelinks.protection.outlook.com'))).toBe('https://example.org/path?a=1&b=2');
  expect(decodeSafelink(wrap('EUR01.SafeLinks.Protection.Outlook.com'))).toBe('https://example.org/path?a=1&b=2');
  for (const text of [wrap('safelinks.protection.outlook.com.evil.example'), wrap('xsafelinks.protection.outlook.com'),
    'https://eur01.safelinks.protection.outlook.com/?data=1', 'https://eur01.safelinks.protection.outlook.com/?url=nonsense'])
    expect(() => decodeSafelink(text)).toThrow(expect.objectContaining({ code: 'not-a-safelink', field: 'url' }));
  expect(() => decodeSafelink('nonsense')).toThrow(expect.objectContaining({ code: 'invalid-url' }));
});
test('basic auth', () => {   // both tokens are the examples of RFC 7617
  expect(basicAuthHeader({ username: 'Aladdin', password: 'open sesame' })).toEqual({ header: 'Authorization: Basic QWxhZGRpbjpvcGVuIHNlc2FtZQ==', token: 'QWxhZGRpbjpvcGVuIHNlc2FtZQ==' });
  expect(basicAuthHeader({ username: 'test', password: '123£' }).token).toBe('dGVzdDoxMjPCow==');
  expect(basicAuthHeader({ username: '', password: '' }).token).toBe('Og==');
  expect(() => basicAuthHeader({ username: 'a:b', password: '' })).toThrow(expect.objectContaining({ code: 'invalid-username', field: 'username' }));
  expect(() => basicAuthHeader({ username: 'a', password: 'x\ny' })).toThrow(expect.objectContaining({ code: 'invalid-characters', field: 'password' }));
});
```

- [ ] **Step 2: Run; expect FAIL. Step 3: Implement** with the platform's `URL` (the same class in Node 24, workers and browsers; no package) and the Base64 helper core already has.
- [ ] **Step 4: Manifests, messages, aliases, pending list (three slugs), inline budget rows** (a 2,000-character URL of 600 parameters; an 8,000-character safelink). `secrets.spec.ts`: the Basic-auth fields and a parsed URL reach neither the page URL nor browser storage.
- [ ] **Step 5: Run all checks,** `pnpm openapi:write`, `pnpm e2e`. **Step 6: Commit** `feat(tools): URL parser`, `feat(tools): safelink decoder`, `feat(tools): Basic-auth header`.

---

### Task 4: User-agent parser

**Files:** `pnpm new-tool user-agent --category web`; `packages/core/src/useragent/useragent.ts` (+ test), `packages/core/package.json` (`bowser`), manifest, messages, pending list, `check-build.ts`, `inlineBudget.test.ts`

**Interfaces:**
- Produces: `parseUserAgent(text: string)` returning ten strings, `''` when unknown: `browserName, browserVersion, engineName, engineVersion, osName, osVersion, osVersionName, platformType, platformVendor, platformModel`.
- Mode `parse`: input `{ userAgent: 1..1,000 characters }`, `urlFields: ['userAgent']`. Alias `user-agent-parser`. Error `invalid-user-agent` (field `userAgent`) for text that is empty after trimming. A user agent the library does not know is a result of empty strings, not an error.

- [ ] **Step 1: Write the failing test**

```ts
test('user agents', () => {
  expect(parseUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36')).toEqual({
    browserName: 'Chrome', browserVersion: '120.0.0.0', engineName: 'Blink', engineVersion: '', osName: 'Windows', osVersion: 'NT 10.0',
    osVersionName: '10', platformType: 'desktop', platformVendor: '', platformModel: '' });
  expect(parseUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1'))
    .toMatchObject({ browserName: 'Safari', browserVersion: '17.1', engineName: 'WebKit', engineVersion: '605.1.15', osName: 'iOS', platformType: 'mobile', platformVendor: 'Apple', platformModel: 'iPhone' });
  expect(parseUserAgent('Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0')).toMatchObject({ browserName: 'Firefox', osName: 'Linux', engineName: 'Gecko' });
  expect(Object.values(parseUserAgent('curl/8.4.0')).every((value) => value === '')).toBe(true);
  expect(() => parseUserAgent('   ')).toThrow(expect.objectContaining({ code: 'invalid-user-agent', field: 'userAgent' }));
});
```

- [ ] **Step 2: Run; expect FAIL. Step 3: Implement** with `Bowser.parse`; any exception from the library is `invalid-user-agent`.
- [ ] **Step 4: Measure** the library on 1,000 characters in the shapes most likely to be slow in its patterns (one character repeated: `(`, `/`, `;`, a space, a digit; `Mozilla/5.0 (` followed by 980 of each). Above 100 ms, make the mode `heavy`; above 2 s, lower the cap and report. Add the inline budget row with the slowest.
- [ ] **Step 5: Manifest, messages, alias, pending list, `LIBRARIES` marker.**
- [ ] **Step 6: Run all checks,** `pnpm openapi:write`, `pnpm e2e`. **Step 7: Commit** `feat(tools): user-agent parser`.

---

### Task 5: Reference tools: HTTP status codes, MIME types, git cheat sheet

**Files:** `pnpm new-tool http-status --category web --ui custom`, `pnpm new-tool mime --category web`, `pnpm new-tool git-cheat-sheet --category devops --ui custom`; `packages/core/src/reference/{httpStatus.ts,gitSheet.ts}`, `packages/core/src/mime/mime.ts` (+ tests), `packages/core/package.json` (`mime-db`), manifests, `apps/web/src/components/ReferenceSheet.svelte` (+ test; replaces `apps/web/src/tools/regex/SheetView.svelte`), `apps/web/src/tools/{http-status,git-cheat-sheet}/{UI.svelte,meanings.ts,UI.test.ts}`, messages, pending list, `check-build.ts`, `inlineBudget.test.ts`

**Interfaces:**
- Produces:

```ts
export interface HttpStatus { code: number; name: string; category: 'informational' | 'success' | 'redirection' | 'client-error' | 'server-error'; description: string }
export function listHttpStatus(query: string): HttpStatus[];
export interface GitEntry { id: string; section: 'setup' | 'start' | 'changes' | 'branches' | 'merge' | 'remote' | 'inspect' | 'undo' | 'stash' | 'tags'; command: string; description: string }
export const GIT_CHEAT_SHEET: readonly GitEntry[];
export function mimeByExtension(extension: string): string[];
export function mimeByType(type: string): { extensions: string[]; compressible: boolean | null; charset: string };
export function listMime(query: string): { total: number; entries: Array<{ type: string; extensions: string }> };
```

```svelte
<!-- ReferenceSheet.svelte: sections in the given order; `term` in monospace with a copy button; the meaning from
     `meanings[id]`, else the entry's English text. With `filter`, a search box narrows the entries as text. -->
<ReferenceSheet {entries} {meanings} {sectionLabel} filter={true} />
<!-- entries: Array<{ id: string; section: string; term: string; meaning: string }> -->
```

- `http-status` mode `list`: input `{ query ≤ 64 = '' }`, output `{ entries }`, `urlFields: ['query']`. Alias `http-status-codes`. The 62 assigned codes: 100 to 103; 200 to 208, 226; 300 to 305, 307, 308; 400 to 418, 421 to 426, 428, 429, 431, 451; 500 to 508, 510, 511. `name` is the reason phrase of the IANA registry (418: `I'm a teapot`). One description sentence each, at most 160 characters. A query matches the code's digits, the name or the description, without regard to case; an empty query matches all.
- `git-cheat-sheet` mode `list`: input `{}`, output `{ entries }`. Alias `git-memo`. 40 to 60 entries over the ten sections, every command valid for git 2.40 or later, descriptions at most 120 characters.
- `mime` modes: `by-extension` (input `{ extension: 1..32 }`, output `{ types }`; a leading dot and case are ignored; alias `mime-types`), `by-type` (input `{ type: 3..128 }`, output as above; case ignored), `list` (input `{ query ≤ 64 = '' }`; only types that have an extension, sorted by type, the first 200 that match; `total` is the number that match; `extensions` joined with `, `; a query matches a type or one of its extensions as a substring, case ignored). `urlFields` on all inputs. Errors: `unknown-extension` (field `extension`), `unknown-type` (field `type`).

- [ ] **Step 1: Write the failing tests**

```ts
test('http status', () => {
  const all = listHttpStatus('');
  expect(all).toHaveLength(62);
  expect(all.map((entry) => entry.code)).toEqual([...all.map((entry) => entry.code)].sort((a, b) => a - b));
  expect(listHttpStatus('404')[0]).toMatchObject({ code: 404, name: 'Not Found', category: 'client-error' });
  expect(listHttpStatus('TEAPOT').map((entry) => entry.code)).toEqual([418]);
  expect(listHttpStatus('zzzz')).toEqual([]);
  for (const entry of all) { expect(entry.description.length).toBeLessThanOrEqual(160); expect(Math.floor(entry.code / 100)).toBe(['informational', 'success', 'redirection', 'client-error', 'server-error'].indexOf(entry.category) + 1); }
});
test('git sheet', () => {
  expect(GIT_CHEAT_SHEET.length).toBeGreaterThanOrEqual(40);
  expect(new Set(GIT_CHEAT_SHEET.map((entry) => entry.id)).size).toBe(GIT_CHEAT_SHEET.length);
  for (const entry of GIT_CHEAT_SHEET) { expect(entry.command).toMatch(/^git /); expect(entry.id).toMatch(/^[a-z0-9_]+$/); expect(entry.description.length).toBeLessThanOrEqual(120); }
});
test('mime', () => {
  expect(mimeByExtension('.JSON')).toEqual(['application/json']);
  expect(mimeByExtension('mp4')).toEqual(['application/mp4', 'video/mp4']);
  expect(mimeByType('Image/JPEG')).toEqual({ extensions: ['jpg', 'jpeg', 'jpe'], compressible: false, charset: '' });
  expect(mimeByType('application/json')).toMatchObject({ compressible: true, charset: 'UTF-8' });
  expect(listMime('')).toMatchObject({ total: 1015 });
  expect(listMime('').entries).toHaveLength(200);
  expect(listMime('image/jpeg').entries).toEqual([{ type: 'image/jpeg', extensions: 'jpg, jpeg, jpe' }]);
  expect(() => mimeByExtension('nope')).toThrow(expect.objectContaining({ code: 'unknown-extension', field: 'extension' }));
  expect(() => mimeByType('x/y')).toThrow(expect.objectContaining({ code: 'unknown-type', field: 'type' }));
});
```

- [ ] **Step 2: Run; expect FAIL. Step 3: Implement.** `mime-db` is loaded on first use (one lazy chunk); the extension index is built once.
- [ ] **Step 4: `ReferenceSheet`.** Move the regex sheet view into the shared component without changing what the regex page shows (its tests keep passing unchanged, apart from the import). Component tests: sections in order, a term with `<img src=x onerror=alert(1)>` is text, the German page shows a German meaning, the filter narrows and says when nothing matches. `http-status` and `git-cheat-sheet` each get a `UI.svelte` that runs `list` once and a `meanings.ts` listing its messages one by one (`tool_http-status_sheet_<code>`, `tool_git-cheat-sheet_sheet_<id>`); a test per tool requires a message in both catalogues for every entry.
- [ ] **Step 5: Manifests, messages, aliases, pending list (three slugs), `LIBRARIES` marker for `mime-db`, inline budget rows** (the three `list` modes with an empty query).
- [ ] **Step 6: Run all checks,** `pnpm openapi:write`, `pnpm e2e`. **Step 7: Commit** `feat(tools): HTTP status codes`, `feat(tools): MIME types`, `feat(tools): git cheat sheet`.

---

### Task 6: An output shown as an image, and the SVG placeholder

**Files:** `packages/tools/src/contract.ts`, `packages/tools/src/manifests.test.ts`, `apps/web/src/lib/formModel.ts`, `apps/web/src/components/FormOutput.svelte` (+ tests), `pnpm new-tool svg-placeholder --category web`; `packages/core/src/svg/{escape.ts,placeholder.ts}` (+ tests), manifest, messages, pending list, `inlineBudget.test.ts`, `docs/adding-a-tool.md`

**Interfaces:**
- Produces:

```ts
// contract.ts, in ModeUi
/** Names a string output field that holds a complete SVG document. The form shows it through an <img> with a data:
 *  URL (where scripts in the SVG never run), offers it as a download, and still shows its source as text. */
imageField?: string;
// escape.ts
/** `&`, `<`, `>`, `"` and `'` as entities; control characters other than tab and line breaks are dropped. */
export function escapeMarkup(text: string): string;
// placeholder.ts
export function svgPlaceholder(input: { width: number; height: number; text: string; fontSize: number; background: string; color: string }): { svg: string; dataUri: string };
```

- Mode `generate`: input `{ width: integer 1..10,000 = 600, height: integer 1..10,000 = 400, text ≤ 100 = '', fontSize: integer 1..1,000 = 40, background = '#cccccc', color = '#333333' }`, both colours matching `^#[0-9a-fA-F]{6}$` in the schema; `ui.imageField: 'svg'`; `urlFields`: all. Alias `svg-placeholder-generator`. An empty `text` shows `<width>x<height>`. `dataUri` is `data:image/svg+xml;base64,` plus the Base64 of the UTF-8 bytes.

- [ ] **Step 1: Write the failing tests**

```ts
const base = { width: 600, height: 400, text: '', fontSize: 40, background: '#cccccc', color: '#333333' };
test('placeholder', () => {
  const { svg, dataUri } = svgPlaceholder(base);
  expect(svg).toBe('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400" viewBox="0 0 600 400"><rect width="600" height="400" fill="#cccccc"/>'
    + '<text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" font-family="monospace" font-size="40" fill="#333333">600x400</text></svg>');
  expect(atob(dataUri.replace('data:image/svg+xml;base64,', ''))).toBe(svg);
  expect(svgPlaceholder({ ...base, text: '</text><script>alert(1)</script>&"\'' }).svg).toContain('>&lt;/text&gt;&lt;script&gt;alert(1)&lt;/script&gt;&amp;&quot;&#39;</text>');
  expect(svgPlaceholder({ ...base, text: 'Grüße 😀' }).dataUri).toMatch(/^data:image\/svg\+xml;base64,[A-Za-z0-9+/]+=*$/);
});
```

Schema test: `background: 'red'`, `'#ccc'` and `'#cccccc" onload="alert(1)'` are refused with the field named. Contract test (`manifests.test.ts`): a mode's `ui.imageField` names a string field of its output. `FormOutput` test: for a mode with `imageField`, the output has one `<img>` whose `src` starts with `data:image/svg+xml;base64,` and whose `alt` is the field's label, a download button, and the source as text; an SVG containing `<script>` adds no `script` element to the document; an empty or missing field shows no image.

- [ ] **Step 2: Run; expect FAIL. Step 3: Implement.** The image is limited to the pane's width and keeps its aspect ratio; the download is `<slug>.svg` with type `image/svg+xml`.
- [ ] **Step 4: Manifest, messages, alias, pending list, inline budget row.** `docs/adding-a-tool.md`: a paragraph on `imageField` and why only SVG through `<img>`.
- [ ] **Step 5: Run all checks,** `pnpm openapi:write`, `pnpm e2e` (zero CSP violations with the image shown). **Step 6: Commit** `feat(web): show an SVG output as an image`, `feat(tools): SVG placeholder`.

---

### Task 7: QR codes

**Files:** `pnpm new-tool qr --category web`; `packages/core/src/qr/qr.ts` (+ test), `packages/core/package.json` (`uqr`), manifest, messages, pending list, `check-build.ts`, `inlineBudget.test.ts`, `tests/e2e/specs/secrets.spec.ts`

**Interfaces:**
- Consumes: `ui.imageField` (Task 6).
- Produces:

```ts
export type QrOptions = { ecc: 'L' | 'M' | 'Q' | 'H'; foreground: string; background: string };
export function qrSvg(text: string, options: QrOptions): string;
export function wifiPayload(input: { ssid: string; password: string; encryption: 'WPA' | 'WEP' | 'nopass'; hidden: boolean }): string;
```

- Mode `text`: input `{ text: 1..2,953 characters (textarea), ecc = 'M', foreground = '#000000', background = '#ffffff' }` (colours `^#[0-9a-fA-F]{6}$`), output `{ svg }`, `ui.imageField: 'svg'`; `urlFields` and `persistFields`: the three options only. Alias `qrcode-generator`.
- Mode `wifi`: input `{ ssid: 1..32, password ≤ 63 = '' (widget secret), encryption = 'WPA', hidden = false, ecc, foreground, background }`, output `{ svg, payload }`, `secret: true`, `ui.imageField: 'svg'`; no `urlFields`; `persistFields`: `ecc`, the colours. Alias `wifi-qrcode-generator`.
- Payload: `WIFI:T:<encryption>;S:<ssid>;P:<password>;H:true;;` with `P:` left out for `nopass` and `H:` left out unless hidden; in `ssid` and `password` the characters `\`, `;`, `,`, `:` and `"` get a backslash.
- Errors: `too-long` (field `text`, or `ssid` in `wifi`: the data does not fit a QR code at the chosen error correction), `ssid-too-long` (more than 32 UTF-8 bytes), `missing-password` (field `password`: WPA or WEP without one).

- [ ] **Step 1: Write the failing test**

```ts
const options = { ecc: 'M' as const, foreground: '#000000', background: '#ffffff' };
test('qr', () => {
  const svg = qrSvg('hello', options);
  expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 290 290"><rect fill="#ffffff" width="290" height="290"/><path fill="#000000" d="M40,40h10v10h-10z')).toBe(true);
  expect(qrSvg('hello', options)).toBe(svg);
  expect(qrSvg('hello', { ...options, ecc: 'H' })).not.toBe(svg);
  expect(qrSvg('a'.repeat(2_953), { ...options, ecc: 'L' }).length).toBeGreaterThan(100_000);
  expect(() => qrSvg('a'.repeat(2_000), { ...options, ecc: 'H' })).toThrow(expect.objectContaining({ code: 'too-long', field: 'text' }));
  expect(() => qrSvg('é'.repeat(2_000), { ...options, ecc: 'L' })).toThrow(expect.objectContaining({ code: 'too-long' }));
});
test('wifi', () => {
  expect(wifiPayload({ ssid: 'Home', password: 'secret12', encryption: 'WPA', hidden: false })).toBe('WIFI:T:WPA;S:Home;P:secret12;;');
  expect(wifiPayload({ ssid: 'My;Net', password: 'p:a\\ss"1,', encryption: 'WEP', hidden: true })).toBe('WIFI:T:WEP;S:My\\;Net;P:p\\:a\\\\ss\\"1\\,;H:true;;');
  expect(wifiPayload({ ssid: 'Open', password: 'ignored', encryption: 'nopass', hidden: false })).toBe('WIFI:T:nopass;S:Open;;');
  expect(() => wifiPayload({ ssid: 'Home', password: '', encryption: 'WPA', hidden: false })).toThrow(expect.objectContaining({ code: 'missing-password', field: 'password' }));
  expect(() => wifiPayload({ ssid: 'ä'.repeat(17), password: 'x', encryption: 'WPA', hidden: false })).toThrow(expect.objectContaining({ code: 'ssid-too-long', field: 'ssid' }));
});
```

Schema test: a colour such as `red" onload="alert(1)` is refused before core runs.

- [ ] **Step 2: Run; expect FAIL. Step 3: Implement** with `uqr` (`renderSVG` with `ecc`, `border: 4`, `blackColor`, `whiteColor`). The library's "data too long" exception becomes `too-long`; nothing else is caught.
- [ ] **Step 4: Measure** the largest accepted code (2,953 characters at `L`): time and output size. Above 100 ms, `heavy`. Inline budget rows for both modes.
- [ ] **Step 5: Manifest, messages** (the four error-correction levels with their recovery share: 7, 15, 25, 30 percent), aliases, pending list (two slugs), `LIBRARIES` marker. `secrets.spec.ts`: QR text, SSID and Wi-Fi password reach neither the URL nor browser storage.
- [ ] **Step 6: Run all checks,** `pnpm openapi:write`, `pnpm e2e`. **Step 7: Commit** `feat(tools): QR codes`.

---

### Task 8: Markdown to HTML, and meta tags

**Files:** `pnpm new-tool markdown --category web`, `pnpm new-tool meta-tags --category web`; `packages/core/src/markdown/markdown.ts`, `packages/core/src/metatags/metatags.ts` (+ tests), `packages/core/package.json` (`micromark`, `micromark-extension-gfm`), manifests, messages, pending list, `check-build.ts`, `inlineBudget.test.ts` or `pool.test.ts`, README (Known limits)

**Interfaces:**
- Consumes: `escapeMarkup` (Task 6).
- Produces: `markdownToHtml(markdown: string): string` and

```ts
export function generateMetaTags(input: {
  title: string; description: string; url: string; image: string; imageAlt: string; siteName: string; locale: string;
  type: 'website' | 'article'; twitterCard: 'summary' | 'summary_large_image'; twitterSite: string; twitterCreator: string;
}): string;
```

- `markdown` mode `to-html`: input `{ markdown ≤ 100,000 characters (textarea) }`, output `{ text }`; no `urlFields`, no `persistFields`. Alias `markdown-to-html`. CommonMark plus GFM (tables, task lists, strikethrough, autolinks). Raw HTML is escaped and unsafe link protocols give an empty `href`: the library's defaults, which must not be switched off.
- `meta-tags` mode `generate`: input: the eleven fields, strings default `''` with caps `title` 200, `description` 500, `url` and `image` 2,000, `imageAlt` 200, `siteName` 100, `locale` 20, `twitterSite` and `twitterCreator` 50; `type = 'website'`, `twitterCard = 'summary_large_image'`; output `{ text }`; `urlFields`: all. Alias `og-meta-generator`. One tag per line, in this order, a line only when its value is not empty (`og:type` and `twitter:card` always): `<title>`, `description`, `og:title`, `og:description`, `og:type`, `og:url`, `og:image`, `og:image:alt`, `og:site_name`, `og:locale`, `twitter:card`, `twitter:title`, `twitter:description`, `twitter:image`, `twitter:image:alt`, `twitter:site`, `twitter:creator`. `og:` tags use `property`, the others `name`. Error `invalid-url` (field `url` or `image`): not empty and not an absolute `http:` or `https:` URL; the value is written as typed.

- [ ] **Step 1: Write the failing tests**

```ts
test.each([
  ['# Hi\n\nSome *text* and `code`.', '<h1>Hi</h1>\n<p>Some <em>text</em> and <code>code</code>.</p>'],
  ['| a | b |\n|---|---|\n| 1 | 2 |', '<table>\n<thead>\n<tr>\n<th>a</th>\n<th>b</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>1</td>\n<td>2</td>\n</tr>\n</tbody>\n</table>'],
  ['- [ ] todo\n- [x] done', '<ul>\n<li><input type="checkbox" disabled="" /> todo</li>\n<li><input type="checkbox" disabled="" checked="" /> done</li>\n</ul>'],
  ['~~gone~~ https://example.org', '<p><del>gone</del> <a href="https://example.org">https://example.org</a></p>'],
  ['<script>alert(1)</script>\n\n[x](javascript:alert(1)) ![i](data:text/html,x)', '&lt;script&gt;alert(1)&lt;/script&gt;\n<p><a href="">x</a> <img src="" alt="i" /></p>'],
  ['<b>bold</b>', '<p>&lt;b&gt;bold&lt;/b&gt;</p>'],
  ['', ''],
])('%j', (markdown, html) => {
  expect(markdownToHtml(markdown)).toBe(html);
});
const tags = { title: '', description: '', url: '', image: '', imageAlt: '', siteName: '', locale: '', type: 'website' as const, twitterCard: 'summary' as const, twitterSite: '', twitterCreator: '' };
test('meta tags', () => {
  expect(generateMetaTags(tags)).toBe('<meta property="og:type" content="website">\n<meta name="twitter:card" content="summary">');
  expect(generateMetaTags({ ...tags, title: 'Tom & "Jerry"', description: 'A <b>cat</b>', url: 'https://example.org/a?b=1&c=2' })).toBe([
    '<title>Tom &amp; &quot;Jerry&quot;</title>', '<meta name="description" content="A &lt;b&gt;cat&lt;/b&gt;">',
    '<meta property="og:title" content="Tom &amp; &quot;Jerry&quot;">', '<meta property="og:description" content="A &lt;b&gt;cat&lt;/b&gt;">',
    '<meta property="og:type" content="website">', '<meta property="og:url" content="https://example.org/a?b=1&amp;c=2">',
    '<meta name="twitter:card" content="summary">', '<meta name="twitter:title" content="Tom &amp; &quot;Jerry&quot;">',
    '<meta name="twitter:description" content="A &lt;b&gt;cat&lt;/b&gt;">',
  ].join('\n'));
  expect(generateMetaTags({ ...tags, siteName: '"><script>alert(1)</script>' })).not.toContain('<script>');
  for (const [field, value] of [['url', 'javascript:alert(1)'], ['url', 'example.org'], ['image', '/logo.png']] as const)
    expect(() => generateMetaTags({ ...tags, [field]: value })).toThrow(expect.objectContaining({ code: 'invalid-url', field }));
});
```

- [ ] **Step 2: Run; expect FAIL. Step 3: Implement** (`micromark` with `gfm()` and `gfmHtml()`; no option that allows dangerous HTML or protocols).
- [ ] **Step 4: Measure** `markdownToHtml` on 100,000 characters of each of: `[`, `*`, `_`, `` ` ``, `>`, `- ` nested by indentation, `<`, `|` table rows, `![`, alternating `*a `, and ordinary prose. Report the table (time, output length). Above 100 ms for any shape, the mode is `heavy` (with a `pool.test.ts` case: the slowest shape ends in a result or the time-limit error, and a call right after it succeeds); above 2 s, lower the cap to the largest size that stays under 2 s and report. Output length: check it against `MAX_WRITTEN_LENGTH` and say in the report which shape expands most.
- [ ] **Step 5: Manifests, messages, aliases, pending list (two slugs), `LIBRARIES` marker, inline budget rows.** README Known limits: raw HTML in Markdown is escaped; no preview.
- [ ] **Step 6: Run all checks,** `pnpm openapi:write`, `pnpm e2e`. **Step 7: Commit** `feat(tools): Markdown to HTML`, `feat(tools): meta tags`.

---

### Task 9: Colour converter

**Files:** `pnpm new-tool color --category web`; `packages/core/src/color/color.ts` (+ test), `packages/core/package.json` (`culori`), manifest, messages, pending list, `check-build.ts`, `inlineBudget.test.ts`

**Interfaces:**
- Produces: `convertColor(text: string): { hex: string; rgb: string; hsl: string; hwb: string; lch: string; oklch: string; cmyk: string; name: string }`.
- Mode `convert`: input `{ color: 1..100 characters }`, `urlFields: ['color']`. Alias `color-converter`. Error `invalid-color` (field `color`).
- Rules: the text is trimmed (the library does not); then any CSS colour the library reads. The colour is converted to sRGB and clamped into gamut first; every output is computed from that. Numbers are rounded to two decimals (the first two numbers of `oklch` to four), trailing zeros dropped, `-0` written `0`, a missing hue written `0`. With an alpha below 1: `hex` has eight digits and the others end in ` / <alpha>`. `cmyk` is `k = 1 − max(r, g, b)` and the usual ratios, in percent. `name` is the CSS colour name whose value is exactly this colour with alpha 1 (the alphabetically first when two names share a value), else `''`.

- [ ] **Step 1: Write the failing test**

```ts
test('colours', () => {
  const orange = { hex: '#ff8800', rgb: 'rgb(255 136 0)', hsl: 'hsl(32 100% 50%)', hwb: 'hwb(32 0% 0%)', lch: 'lch(69.4 86.39 61.14)',
    oklch: 'oklch(0.7442 0.1812 56.46)', cmyk: 'cmyk(0% 46.67% 100% 0%)', name: '' };
  for (const text of ['#ff8800', ' #F80 ', 'rgb(255 136 0)', 'rgb(255, 136, 0)', 'hsl(32 100% 50%)']) expect(convertColor(text)).toEqual(orange);
  expect(convertColor('rebeccapurple')).toMatchObject({ hex: '#663399', hsl: 'hsl(270 50% 40%)', hwb: 'hwb(270 20% 40%)', name: 'rebeccapurple' });
  expect(convertColor('#f80c')).toMatchObject({ hex: '#ff8800cc', rgb: 'rgb(255 136 0 / 0.8)', name: '' });
  expect(convertColor('#00ffff').name).toBe('aqua');
  expect(convertColor('#808080')).toMatchObject({ hsl: 'hsl(0 0% 50.2%)', name: 'gray' });
  expect(convertColor('transparent')).toMatchObject({ hex: '#00000000', name: '' });
  expect(convertColor('color(display-p3 1 0 0)').hex).toBe('#ff0000');
  for (const text of ['nonsense', '#ggg', '   ', 'rgb(1 2)']) expect(() => convertColor(text)).toThrow(expect.objectContaining({ code: 'invalid-color', field: 'color' }));
});
```

- [ ] **Step 2: Run; expect FAIL. Step 3: Implement** with `culori` (`parse`, the converters, `colorsNamed`); the output strings are written by tooly's own formatter, not the library's, so the rounding above holds. If the chunk is above 30 KiB gzip, import from `culori/fn` and register only the modes used.
- [ ] **Step 4: Manifest, messages, alias, pending list, `LIBRARIES` marker, inline budget row.**
- [ ] **Step 5: Run all checks,** `pnpm openapi:write`, `pnpm e2e`. **Step 6: Commit** `feat(tools): colour converter`.

---

### Task 10: chmod calculator, and docker run to compose

**Files:** `pnpm new-tool chmod --category devops`, `pnpm new-tool containers --category devops`; `packages/core/src/chmod/chmod.ts`, `packages/core/src/containers/{words.ts,options.ts,compose.ts}` (+ tests), manifests, messages, pending list, `inlineBudget.test.ts`, README (Known limits)

**Interfaces:**
- Produces:

```ts
export type Permissions = Record<'ownerRead' | 'ownerWrite' | 'ownerExecute' | 'groupRead' | 'groupWrite' | 'groupExecute' | 'otherRead' | 'otherWrite' | 'otherExecute', boolean>;
export function chmod(input: Permissions): { octal: string; symbolic: string; command: string };
/** POSIX shell words: single quotes, double quotes with `\"`, `\\`, `\$` and `` \` ``, a backslash before any other
 *  character outside quotes, backslash-newline as nothing. No expansion of `$`, `~` or globs. */
export function splitWords(command: string): string[];
export function runToCompose(command: string): { compose: string; ignored: string[] };
```

- `chmod` mode `calculate`: the nine booleans, default `false`; `urlFields`: all. Alias `chmod-calculator`. `command` is `chmod <octal> path`.
- `containers` mode `run-to-compose`: input `{ command: 1..10,000 characters (textarea) }`; no `urlFields`, no `persistFields`. Alias `docker-run-to-docker-compose-converter`.
- The command is `docker run`, `docker container run` or `docker create`, optionally after `sudo`. Options come before the image; everything after the image is `command`. A long option takes its value as `--name=web` or `--name web`; short options combine (`-it`, `-dp 80:80`: only the last may take a value).
- Option table (`options.ts`), compose key in the service, in this order: `image`; `--name` → `container_name`; `-h`/`--hostname` → `hostname`; `-u`/`--user` → `user`; `-w`/`--workdir` → `working_dir`; `--entrypoint` → `entrypoint`; `-p`/`--publish` → `ports[]`; `--expose` → `expose[]`; `-v`/`--volume` → `volumes[]`; `--tmpfs` → `tmpfs[]`; `-e`/`--env` → `environment[]`; `--env-file` → `env_file[]`; `-l`/`--label` → `labels[]`; `--network`/`--net` → `network_mode` for `host`, `none`, `bridge` and `container:…`, else `networks[]`; `--add-host` → `extra_hosts[]`; `--dns` → `dns[]`; `--link` → `links[]`; `--restart` → `restart`; `-i`/`--interactive` → `stdin_open: true`; `-t`/`--tty` → `tty: true`; `--privileged` → `privileged: true`; `--read-only` → `read_only: true`; `--init` → `init: true`; `--cap-add`/`--cap-drop` → `cap_add[]`/`cap_drop[]`; `--device` → `devices[]`; `--security-opt` → `security_opt[]`; `--sysctl` → `sysctls[]`; `--ulimit` → `ulimits` (`name=soft[:hard]`); `-m`/`--memory` → `mem_limit`; `--cpus` → `cpus` (a number); `--shm-size` → `shm_size`; `--pid` → `pid`; `--ipc` → `ipc`; `--platform` → `platform`; `--pull` → `pull_policy`; `--log-driver` → `logging.driver`; `--log-opt` → `logging.options`; last `command` (a list of words).
- `-d`/`--detach` is dropped. `--rm`, and any unknown long option written with `=`, are skipped and their names listed in `ignored`.
- The service is named after `--name`, else after the last path segment of the image without tag or digest; characters outside `[a-zA-Z0-9._-]` become `-`. A volume whose source does not start with `/`, `.` or `~` is a named volume and is declared under top-level `volumes` (`name: {}`); a network in `networks[]` is declared under top-level `networks` with `external: true`. No `version` key. Written with the `yaml` package core already has; port mappings are written in double quotes.
- Errors, all on field `command`: `not-docker-run`, `invalid-command` (an open quote, a trailing backslash), `no-image`, `unknown-option` (an option outside the table without `=`: the tool cannot know whether the next word is its value), `missing-value` (a value option at the end, or a combined short option that takes a value before its last letter).

- [ ] **Step 1: Write the failing tests**

```ts
test('chmod', () => {
  const none = { ownerRead: false, ownerWrite: false, ownerExecute: false, groupRead: false, groupWrite: false, groupExecute: false, otherRead: false, otherWrite: false, otherExecute: false };
  expect(chmod(none)).toEqual({ octal: '000', symbolic: '---------', command: 'chmod 000 path' });
  expect(chmod({ ...none, ownerRead: true, ownerWrite: true, ownerExecute: true, groupRead: true, groupExecute: true, otherRead: true, otherExecute: true }))
    .toEqual({ octal: '755', symbolic: 'rwxr-xr-x', command: 'chmod 755 path' });
  expect(chmod({ ...none, ownerRead: true, ownerWrite: true, groupRead: true }).symbolic).toBe('rw-r-----');
});
test('words', () => {
  expect(splitWords(`a 'b c' "d \\"e\\" $f" g\\ h \\\n i ''`)).toEqual(['a', 'b c', 'd "e" $f', 'g h', 'i', '']);
  for (const text of [`a 'b`, 'a "b', 'a \\']) expect(() => splitWords(text)).toThrow(expect.objectContaining({ code: 'invalid-command' }));
});
const yamlOf = (command: string) => parse(runToCompose(command).compose);   // `parse` from the yaml package
test('run to compose', () => {
  const full = `docker run -d --name web -p 8080:80 -v data:/usr/share/nginx/html:ro -e TZ=UTC --restart unless-stopped nginx:1.27 nginx -g 'daemon off;'`;
  expect(yamlOf(full)).toEqual({
    services: { web: { image: 'nginx:1.27', container_name: 'web', ports: ['8080:80'], volumes: ['data:/usr/share/nginx/html:ro'],
      environment: ['TZ=UTC'], restart: 'unless-stopped', command: ['nginx', '-g', 'daemon off;'] } },
    volumes: { data: {} },
  });
  expect(runToCompose(full).compose).toContain('"8080:80"');
  expect(runToCompose(full).compose).not.toMatch(/^version:/m);
  expect(yamlOf('docker run \\\n  --name=web \\\n  --publish=8080:80 \\\n  nginx:1.27').services.web).toEqual({ image: 'nginx:1.27', container_name: 'web', ports: ['8080:80'] });
  expect(yamlOf('sudo docker container run -it --rm --network=host -e "A=b c" --privileged ubuntu')).toEqual({
    services: { ubuntu: { image: 'ubuntu', environment: ['A=b c'], network_mode: 'host', stdin_open: true, tty: true, privileged: true } } });
  expect(runToCompose('docker run --rm --gpus=all nginx').ignored).toEqual(['--rm', '--gpus']);
  expect(yamlOf('docker run --network backend -v ./conf:/etc/app ghcr.io/org/my_app:1.2@sha256:abc')).toEqual({
    services: { my_app: { image: 'ghcr.io/org/my_app:1.2@sha256:abc', volumes: ['./conf:/etc/app'], networks: ['backend'] } },
    networks: { backend: { external: true } } });
  expect(yamlOf('docker run --cpus 1.5 -m 512m --log-driver json-file --log-opt max-size=10m --ulimit nofile=1024:2048 app').services.app).toMatchObject({
    cpus: 1.5, mem_limit: '512m', logging: { driver: 'json-file', options: { 'max-size': '10m' } }, ulimits: { nofile: { soft: 1024, hard: 2048 } } });
  expect(yamlOf(`docker run -e 'X=a: b #c' -l "k=[1]" app`).services.app).toMatchObject({ environment: ['X=a: b #c'], labels: ['k=[1]'] });
  for (const [command, code] of [['docker ps', 'not-docker-run'], ['podman run nginx', 'not-docker-run'], ['docker run', 'no-image'], ['docker run -p 80:80', 'no-image'],
    ['docker run --frobnicate x nginx', 'unknown-option'], ['docker run nginx -p', undefined], ['docker run --name', 'missing-value'], ['docker run -pd 80:80 nginx', 'missing-value'],
    [`docker run 'nginx`, 'invalid-command']] as const) {
    if (code) expect(() => runToCompose(command)).toThrow(expect.objectContaining({ code, field: 'command' }));
    else expect(yamlOf(command).services.nginx.command).toEqual(['-p']);
  }
});
```

Property (fast-check): for any list of strings without NUL, quoting each word in single quotes (with `'\''` for a quote) and joining with spaces gives the same list back from `splitWords`; and for any environment value, `yamlOf` returns it unchanged (the YAML writer quotes what needs quoting).

- [ ] **Step 2: Run; expect FAIL. Step 3: Implement.** The table is data (option names, compose key, kind: flag, value, list, or a small function for the five that need one), so adding an option is one line.
- [ ] **Step 4: Manifests, messages** (a label for each `chmod` checkbox; `ignored` shown as a list), aliases, pending list (two slugs), inline budget rows (a 10,000-character command of 1,400 `-e` options). README Known limits: the option table; what `unknown-option` means and the `=` way around it; compose to run is not offered.
- [ ] **Step 5: Run all checks,** `pnpm openapi:write`, `pnpm e2e`. **Step 6: Commit** `feat(tools): chmod calculator`, `feat(tools): docker run to compose`.

---

### Task 11: Key codes and device information

Two browser-only tools on the stopwatch pattern.

**Files:** `pnpm new-tool keycode --category web --ui custom`, `pnpm new-tool device-info --category web --ui custom`; manifests, `apps/web/src/tools/keycode/{UI.svelte,describeKey.ts,describeKey.test.ts,UI.test.ts}`, `apps/web/src/tools/device-info/{UI.svelte,readDevice.ts,readDevice.test.ts,UI.test.ts}`, messages, `tests/e2e/drivers.ts`, pending list

**Interfaces:**
- Modes `keycode/watch` and `device-info/show`: `api: false`, empty schemas, as in `docs/adding-a-tool.md`. Aliases `keycode-info`, `device-information`.
- Produces (web only):

```ts
// describeKey.ts
export type KeyLike = Pick<KeyboardEvent, 'key' | 'code' | 'keyCode' | 'location' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey' | 'repeat'>;
export function describeKey(event: KeyLike): { key: string; code: string; keyCode: number; location: 'standard' | 'left' | 'right' | 'numpad';
  modifiers: Array<'ctrl' | 'alt' | 'shift' | 'meta'>; repeat: boolean };
// readDevice.ts
export interface DeviceSource { screen: Pick<Screen, 'width' | 'height' | 'availWidth' | 'availHeight' | 'colorDepth'> & { orientation?: { type: string } };
  window: { innerWidth: number; innerHeight: number; devicePixelRatio: number };
  navigator: Pick<Navigator, 'userAgent' | 'language' | 'languages' | 'platform' | 'vendor' | 'hardwareConcurrency' | 'maxTouchPoints' | 'cookieEnabled' | 'onLine'> & { deviceMemory?: number };
  timeZone: () => string }
/** Rows in a fixed order; a value the browser does not offer is `null` (shown as a dash). */
export function readDevice(source: DeviceSource): Array<{ id: string; value: string | number | boolean | null }>;
```

- [ ] **Step 1: Write the failing tests.** `describeKey`: `{ key: 'a', code: 'KeyA', keyCode: 65, location: 0 }` → standard, no modifiers; left Shift (`location: 1`) with `shiftKey` → `left`, `['shift']`; numpad 1 (`location: 3`); all four modifiers in the fixed order; an unknown location number counts as `standard`. `readDevice`: a full fake source gives every row (screen size as `1920 × 1080`, languages joined with `, `); a source without `orientation` and `deviceMemory` gives `null` for those rows; a `timeZone` that throws gives `null`. UI tests (sources injected as props): pressing a key on the keycode page shows its rows, a key of one space shows the word "Space"/"Leertaste", the page does not call `preventDefault` (Tab still moves focus), and before any key the page says what to do; the device page re-reads on `resize` and shows a dash for `null`.
- [ ] **Step 2: Run; expect FAIL. Step 3: Implement.** The key listener is on `window`, added on mount and removed on unmount; the last key is announced in a polite live region. Neither page sends, stores or puts anything in the URL.
- [ ] **Step 4: Messages** (row labels, location names), aliases, pending list (two slugs), e2e drivers (press `a`; read the user-agent row), and the network spec covers both.
- [ ] **Step 5: Run all checks,** `pnpm openapi:write` (expect no diff), `pnpm e2e`. **Step 6: Commit** `feat(tools): key codes`, `feat(tools): device information`.

---

### Task 12: Emoji picker

**Files:** `pnpm new-tool emoji --category web --ui custom`; manifest, `apps/web/package.json` (`unicode-emoji-json`), `apps/web/src/tools/emoji/{UI.svelte,search.ts,search.test.ts,UI.test.ts}`, messages, `check-build.ts`, `tests/e2e/drivers.ts`, pending list

**Interfaces:**
- Mode `search`: `api: false`, empty schemas. Alias `emoji-picker`.
- Produces (web only):

```ts
// search.ts
export interface Emoji { emoji: string; name: string; slug: string; group: string }
/** Every word of the query must occur in the name or slug, without regard to case; an empty query keeps all.
 *  The order of the data is kept. */
export function searchEmoji(all: readonly Emoji[], query: string): Emoji[];
/** `U+1F44D U+1F3FD` for each code point. */
export function codePoints(emoji: string): string;
```

- [ ] **Step 1: Write the failing tests.** `searchEmoji` over a small fixture: `'grin'` finds "grinning face"; `'FACE grin'` the same; `'thumbs up'` finds 👍; `''` keeps all in order; `'zzz'` gives none; a query of 1,000 characters does not throw. `codePoints('👍🏽')` is `U+1F44D U+1F3FD`. UI test (data and clipboard injected): the nine groups appear as headings in the data's order; typing filters; clicking an emoji writes it to the clipboard and announces "Copied" in a polite live region; a failed clipboard write shows the error text; each emoji is a button whose accessible name is its name; nothing is requested from another origin. A test over the real package: 1,914 entries, nine groups (update the numbers if the pinned version differs and say so).
- [ ] **Step 2: Run; expect FAIL. Step 3: Implement.** The data (`unicode-emoji-json`'s grouped file) is a dynamic import in the UI, so only this page loads it; while it loads the page says so. The search box is limited to 100 characters. Nothing is stored.
- [ ] **Step 4: Bundle.** `LIBRARIES` marker; the data chunk is referenced by no other page (a `check-build` check); report its gzip size.
- [ ] **Step 5: Messages** (group names in both languages), alias, pending list, e2e driver (search `rocket`, click it).
- [ ] **Step 6: Run all checks,** `pnpm e2e`. **Step 7: Commit** `feat(tools): emoji picker`.

---

### Task 13: Benchmark builder

**Files:** `pnpm new-tool benchmark --category devops --ui custom`; manifest, `apps/web/src/tools/benchmark/{UI.svelte,stats.ts,stats.test.ts,UI.test.ts}`, messages, `tests/e2e/drivers.ts`, pending list

**Interfaces:**
- Mode `build`: `api: false`, empty schemas. Alias `benchmark-builder`.
- Produces (web only):

```ts
// stats.ts
/** Numbers separated by spaces, commas, semicolons or line breaks; `invalid` counts the tokens that are no finite
 *  plain decimal. */
export function parseValues(text: string): { values: number[]; invalid: number };
export interface SuiteRow { position: number; name: string; samples: number; mean: number; variance: number; ratio: number | null }
/** Suites without values are left out. Sorted by mean, lowest first, ties in input order. `variance` is the sample
 *  variance (0 for one value). `ratio` is mean / lowest mean, `null` when the lowest mean is not above 0. */
export function summarise(suites: ReadonlyArray<{ name: string; values: readonly number[] }>): SuiteRow[];
/** Rounded to four decimals, trailing zeros dropped. */
export function formatNumber(value: number): string;
export function toMarkdownTable(rows: readonly SuiteRow[], unit: string): string;
export function toBulletList(rows: readonly SuiteRow[], unit: string): string;
```

- [ ] **Step 1: Write the failing tests**

```ts
test('stats', () => {
  expect(parseValues('10, 12;14\n 1.5  x 1e3')).toEqual({ values: [10, 12, 14, 1.5], invalid: 2 });
  const rows = summarise([{ name: 'B', values: [20, 20] }, { name: 'A', values: [10, 12, 14] }, { name: 'empty', values: [] }]);
  expect(rows).toEqual([
    { position: 1, name: 'A', samples: 3, mean: 12, variance: 4, ratio: 1 },
    { position: 2, name: 'B', samples: 2, mean: 20, variance: 0, ratio: 20 / 12 },
  ]);
  expect(summarise([{ name: 'z', values: [0] }, { name: 'y', values: [5] }]).map((row) => row.ratio)).toEqual([null, null]);
  expect(toMarkdownTable(rows, 'ms')).toBe('| Position | Suite | Samples | Mean | Variance | Ratio |\n| --- | --- | --- | --- | --- | --- |\n| 1 | A | 3 | 12 ms | 4 | 1x |\n| 2 | B | 2 | 20 ms | 0 | 1.6667x |');
  expect(toBulletList(rows, '')).toBe('- 1. A: mean 12, variance 4, 3 samples, 1x\n- 2. B: mean 20, variance 0, 2 samples, 1.6667x');
  expect(toMarkdownTable(summarise([{ name: 'a|b', values: [1] }]), '')).toContain('| a\\|b |');
});
```

UI test: two suites by default; "Add suite" up to 20 (then disabled) and "Remove" down to one; typing values updates the table live; an invalid token marks that field with how many were ignored; a suite name is limited to 60 characters, the unit to 20, a values field to 10,000 characters; the two exports are shown as text with copy buttons; names with `<b>` are shown as text.

- [ ] **Step 2: Run; expect FAIL. Step 3: Implement.** The table headings of the exports stay English (they are pasted into READMEs); the page's own labels are translated. Nothing is stored.
- [ ] **Step 4: Messages, alias, pending list, e2e driver** (fill two suites, read the first table row).
- [ ] **Step 5: Run all checks,** `pnpm e2e`. **Step 6: Commit** `feat(tools): benchmark builder`.

---

### Task 14: Rich-text editor

**Files:** `pnpm new-tool rich-text --category web --ui custom`; manifest, `apps/web/package.json` (`@tiptap/core`, `@tiptap/starter-kit`, `@tiptap/pm`, one exact version for all three), `apps/web/src/tools/rich-text/{UI.svelte,editor.ts,editor.css,UI.test.ts}`, messages, `check-build.ts`, `tests/e2e/drivers.ts`, `tests/e2e/specs/csp.spec.ts` (or the spec that counts CSP violations), pending list, `docs/security-model.md`

**Interfaces:**
- Mode `edit`: `api: false`, empty schemas. Alias `html-wysiwyg-editor`.
- Produces (web only): `createEditor(element: HTMLElement, onChange: (html: string) => void): { command(name: EditorCommand): void; isActive(name: EditorCommand): boolean; destroy(): void }` with `EditorCommand` one of `bold, italic, strike, code, heading1, heading2, heading3, paragraph, bulletList, orderedList, blockquote, codeBlock, horizontalRule, undo, redo`.

- [ ] **Step 1: Prove it runs under the CSP before building the page.** A minimal page with the editor, built and served by the real server: type, apply bold, paste HTML; the console shows no CSP violation. The editor is created with `injectCSS: false` (its styles live in `editor.css`) and the starter kit's link extension off. If a violation remains that only a CSP change would remove, stop and report; do not touch the CSP.
- [ ] **Step 2: Write the failing tests.** In the unit environment: each command changes the HTML as its name says (`bold` on selected text gives `<strong>`; `heading2` gives `<h2>`; `bulletList` gives `<ul><li>`); `undo` restores; `isActive('bold')` follows the selection; setting content from `<p>ok</p><script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">x</a><p style="position:fixed">y</p>` yields HTML with no `script`, `img`, `href`, `style` or `on…` attribute; the HTML pane shows the source as text. If the unit environment cannot host the editor (missing layout APIs), keep these as e2e tests and say so.
- [ ] **Step 3: Implement.** A toolbar of real buttons (`aria-pressed` for marks and blocks, `aria-disabled` for undo and redo with nothing to do; the toolbar has `role="toolbar"` and a label), the editing area with `role="textbox"`, `aria-multiline="true"` and a label, and below it the HTML source as text with copy and download (`rich-text.html`). The editor is destroyed on unmount. Content above 200,000 characters of HTML stops the source pane updating and says so. Nothing is stored and nothing goes to the URL.
- [ ] **Step 4: Bundle.** `LIBRARIES` markers (Tiptap, ProseMirror); the editor chunk is referenced by this page only (`check-build`); report its gzip size. The first-load JavaScript of every other tool page is unchanged.
- [ ] **Step 5: Messages, alias, pending list, e2e driver** (type a word, make it bold, read `<strong>` from the source pane); the CSP spec types, formats and pastes with zero violations. `docs/security-model.md`: a paragraph on why pasted markup cannot run (the editor keeps only what its schema knows; the output is shown as text).
- [ ] **Step 6: Run all checks, `pnpm licenses:check`, `pnpm e2e`. Step 7: Commit** `feat(tools): rich-text editor`.

---

### Task 15: Camera recorder

**Files:** `pnpm new-tool camera --category web --ui custom`; manifest, `apps/web/astro.config.ts` (the approved directive), the tests that pin the CSP (grep for `worker-src`), `apps/web/src/tools/camera/{UI.svelte,media.ts,media.test.ts,UI.test.ts}`, messages, `tests/e2e/{playwright.config.ts,drivers.ts,specs/camera.spec.ts}`, pending list, `docs/security-model.md`, README (Known limits)

**Interfaces:**
- Mode `record`: `api: false`, empty schemas. Alias `camera-recorder`.
- Produces (web only):

```ts
// media.ts
export interface MediaSource {
  available: boolean;                                    // a secure context with navigator.mediaDevices
  getStream(constraints: MediaStreamConstraints): Promise<MediaStream>;
  listDevices(): Promise<Array<{ id: string; kind: 'videoinput' | 'audioinput'; label: string }>>;
  createRecorder(stream: MediaStream, mimeType: string): MediaRecorder;
  supports(mimeType: string): boolean;
}
export const browserMedia: MediaSource;
/** The first of `video/webm;codecs=vp9,opus`, `video/webm`, `video/mp4` the browser supports, else `''`. */
export function pickMimeType(supports: (mimeType: string) => boolean): string;
export function extensionOf(mimeType: string): 'webm' | 'mp4';
export type CameraError = 'unavailable' | 'denied' | 'no-device' | 'in-use' | 'failed';
export function classifyError(error: unknown): CameraError;   // by DOMException name
export const MAX_RECORDING_MS = 600_000;
```

- [ ] **Step 1: The CSP.** Add `media-src 'self' blob:` to the directives in `astro.config.ts`, update every test and document that pins the policy, and add a line to `docs/security-model.md` (why: the page plays back its own recordings; `blob:` URLs are made by the page). No other directive changes.
- [ ] **Step 2: Write the failing tests.** `pickMimeType`, `extensionOf`; `classifyError`: `NotAllowedError` → `denied`, `NotFoundError` and `OverconstrainedError` → `no-device`, `NotReadableError` → `in-use`, anything else → `failed`. UI tests with a fake `MediaSource` and a fake clock: nothing is requested until "Start camera" is pressed; after it, the preview has the stream and the device lists are filled; choosing another camera asks for a new stream and stops the old tracks; "Take photo" offers a PNG download and shows it; "Record" then "Stop" offers a clip with the right extension and a player; a recording stops by itself at `MAX_RECORDING_MS` and says so; "Stop camera", unmount and `pagehide` each stop every track and revoke every object URL the page made; each `CameraError` shows its own message and no exception escapes; with `available: false` the start button is disabled and the page says that HTTPS or localhost is needed; a browser without a supported recording type can still take photos.
- [ ] **Step 3: Run; expect FAIL. Step 4: Implement.** The preview uses `srcObject` and is muted; the microphone is asked for only when "Record sound" is ticked (off by default). A photo is the current frame drawn on a canvas and exported with `toBlob`. Recorded chunks are joined into one `Blob`; a new recording or photo revokes the URL of the one it replaces. Nothing is uploaded, stored or put in the URL.
- [ ] **Step 5: e2e.** `camera.spec.ts` runs with Chromium's fake camera (`--use-fake-ui-for-media-stream`, `--use-fake-device-for-media-stream`, for this spec only): start, the preview has a picture (`videoWidth > 0`), take a photo, record for a second, the clip loads in the player, zero CSP violations, no request to another origin. A second case without the fake-UI flag and with the permission denied shows the `denied` message. If the headless shell supports neither flag, keep the denied case, say so, and do not add a browser.
- [ ] **Step 6: Messages, alias, pending list.** README Known limits: ten minutes; the format is whatever the browser records (WebM in Chrome and Firefox, MP4 in Safari); the server's `Permissions-Policy` already allows camera and microphone for the page itself, and a deployment that overrides that header must do the same.
- [ ] **Step 7: Run all checks,** `pnpm e2e`. **Step 8: Commit** `feat(web): allow blob media for the page's own recordings`, `feat(tools): camera recorder`.

---

### Task 16: Close-out

**Files:** `tests/e2e/specs/{aliases,network,secrets}.spec.ts`, `apps/server/src/test/contract.test.ts`, `packages/cli/src/run.test.ts`, `README.md`, `docs/{security-model.md,adding-a-tool.md}`, `docs/superpowers/plans/2026-11-13-tooly-milestone-2-roadmap.md`

- [ ] **Step 1: Old URLs.** The alias e2e spec covers all twenty-one 2E slugs in both locales, each landing on the right tool and mode. `PENDING_LEGACY_SLUGS` holds exactly `pdf-signature-checker`.
- [ ] **Step 2: Contract tests.** Every new API mode runs through the server contract test and the CLI contract test with exact outputs; no new entry in `EXPECTED_RELAXED` or `RANDOM_OUTPUT`. If one needs relaxing, stop and report. The six browser-only modes appear in neither, and the CLI refuses each with `browser-only`.
- [ ] **Step 3: No network, on every new tool.** The network e2e spec runs each new mode's example and drives each browser-only tool; no request leaves the origin.
- [ ] **Step 4: Sizes.** List the gzip size of each new chunk (bowser, mime-db, micromark, uqr, culori, emoji data, Tiptap). The first-load JS of a generic tool page must not have grown by more than 2 KiB gzip against `main`; if it has, find what leaked into the main thread.
- [ ] **Step 5: Notices.** `THIRD_PARTY_LICENSES.txt` of the web build names every library this plan added; the server's file names those that run on the server.
- [ ] **Step 6: Docs.** README: the tools table gains the twenty tools; "Old URLs" gains Web and DevOps tables; Known limits entries from Tasks 7 to 15 are present. Roadmap: 2E marked done with this plan's file name; the 2E table shows what was built (`markdown`: micromark; `containers`: own code; `qr`: uqr, SVG only; `emoji`: `api: false`); the pending count reads 1.
- [ ] **Step 7: Run all checks, `pnpm pins:check`, `pnpm licenses:check`, `pnpm e2e`. Step 8: Commit** `docs: close out Milestone 2E`.
