/**
 * Verifies a web build: expected pages, reserved paths, the per-page CSP and inline code, no other origins,
 * placeholder hygiene, and reports sizes. Runs after `astro build` (package "build" script) and on any output
 * directory:  node scripts/check-build.ts <dir> [--base=<base path the build was made with>]
 * The default base is the server placeholder; pass --base= (empty) for a BASE_PATH=/ build.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { registry } from '@tooly/tools';
import {
  EDITOR_MARKERS,
  EMOJI_DATA_MARKER,
  NEVER_SHIPPED,
  PHONE_METADATA,
  dataChunkProblems,
  forbiddenLibraries,
  formToolChunk,
  librariesOutside,
  noticeProblems,
  phoneMetadataCopies,
  reachableChunks,
  toolUiChunks,
  uiOnlyLibraryProblems,
} from './bundleChecks.ts';
import { PLACEHOLDER, checkCss, checkHtml, type HtmlReport } from './htmlChecks.ts';
import { ASSET_PACKAGES } from './notices.ts';

const LOCALE_PREFIXES = ['', 'de/'];
const TEXT_EXTENSIONS = /\.(html|js|mjs|css|json|svg|txt|xml|webmanifest)$/;

const args = process.argv.slice(2);
const dir = resolve(args.find((a) => !a.startsWith('--')) ?? 'dist');
const baseArg = args.find((a) => a.startsWith('--base='));
const base = baseArg === undefined ? PLACEHOLDER : baseArg.slice('--base='.length).replace(/\/+$/, '');
const problems: string[] = [];

function walk(root: string): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = join(root, entry.name);
    return entry.isDirectory() ? walk(path) : [relative(dir, path)];
  });
}

if (!existsSync(join(dir, 'index.html'))) {
  console.error(`[check-build] ${dir} has no index.html; build first`);
  process.exit(1);
}
const files = walk(dir).sort();
const htmlFiles = files.filter((f) => f.endsWith('.html'));

// --- Pages -------------------------------------------------------------------------------------------------
const toolPages = LOCALE_PREFIXES.flatMap((prefix) => registry.tools.map((tool) => `${prefix}${tool.slug}.html`));
const aliasSlugs = registry.tools.flatMap((tool) => tool.aliases.map((alias) => alias.slug));
const aliasFiles = aliasSlugs.map((slug) => `${slug}.html`);
const required = [
  'index.html',
  'de/index.html',
  '404.html',
  'search.json',
  'de/search.json',
  'config.json',
  'theme.js',
];
for (const file of [...required, ...toolPages, ...aliasFiles]) {
  if (!files.includes(file)) problems.push(`missing ${file}`);
}
const expectedHtml = 3 + toolPages.length + aliasFiles.length;
if (htmlFiles.length !== expectedHtml)
  problems.push(`expected ${String(expectedHtml)} HTML files, found ${String(htmlFiles.length)}`);
for (const file of files) {
  if (/^(api|internal)(\/|$)/.test(file)) problems.push(`${file} is under a reserved top-level directory`);
}
for (const slug of [...registry.tools.map((t) => t.slug), ...aliasSlugs]) {
  if (/^(api|internal)\//.test(slug)) problems.push(`slug ${slug} starts with a reserved prefix`);
}

// --- HTML and CSS --------------------------------------------------------------------------------------------
const reports = new Map<string, HtmlReport>();
for (const file of htmlFiles) {
  const report = checkHtml(readFileSync(join(dir, file), 'utf8'), { base });
  reports.set(file, report);
  for (const problem of report.problems) problems.push(`${file}: ${problem}`);
}
for (const file of aliasFiles) {
  const target = reports.get(file)?.refreshTarget;
  const alias = registry.resolveAlias(file.replace(/\.html$/, ''));
  if (!alias || !target?.startsWith(`${base}/${alias.tool.slug}?mode=${alias.mode.id}`))
    problems.push(`${file}: meta refresh target "${target ?? '(none)'}" is not ${base}/<tool>?mode=…`);
}
for (const file of files.filter((f) => f.endsWith('.css'))) {
  for (const problem of checkCss(readFileSync(join(dir, file), 'utf8'))) problems.push(`${file}: ${problem}`);
}
const placeholderFiles = files.filter(
  (f) => TEXT_EXTENSIONS.test(f) && readFileSync(join(dir, f), 'utf8').includes('__TOOLY_BASE__'),
);
if (base !== PLACEHOLDER && placeholderFiles.length > 0)
  problems.push(`placeholder left in a build made for base "${base}": ${placeholderFiles.join(', ')}`);
if (base === PLACEHOLDER && !placeholderFiles.includes('index.html'))
  problems.push('index.html does not use the base-path placeholder');

// --- Islands before hydration ------------------------------------------------------------------------------
// Buttons whose state depends on browser storage render disabled and neutral until hydrated (no lost clicks, no
// wrong pressed state announced).
for (const file of htmlFiles) {
  const html = readFileSync(join(dir, file), 'utf8');
  for (const [tag] of html.matchAll(/<button[^>]*data-theme-choice[^>]*>/g))
    if (!/\sdisabled[\s>=]/.test(tag)) problems.push(`${file}: the theme toggle is not rendered disabled`);
  for (const [, tag] of html.matchAll(
    /component-url="[^"]*FavoriteButton[^"]*"[^>]*>(?:<!--[^>]*-->)*(<button[^>]*>)/g,
  ))
    if (!tag || !/\sdisabled[\s>=]/.test(tag) || !tag.includes('aria-pressed="false"'))
      problems.push(`${file}: the favorite button is not rendered disabled and unpressed`);
}

// --- Bundles -------------------------------------------------------------------------------------------------
const jsFiles = files.filter((f) => f.endsWith('.js') && f.startsWith('_astro/'));
const jsText = new Map(jsFiles.map((f) => [f, readFileSync(join(dir, f), 'utf8')]));
// tr46's Unicode mapping table and error texts, and punycode's: the DNS module must never reach the browser.
const FORBIDDEN = ['[[[0,44],2],[[45,46],2]', 'must be satisfied for a non-empty label', 'input needs wider integers'];
for (const [file, code] of jsText)
  for (const marker of FORBIDDEN)
    if (code.includes(marker)) problems.push(`${file} contains tr46/punycode code (${marker})`);
const workers = jsFiles.filter((f) => /\/modeWorker-[\w-]+\.js$/.test(f));
if (workers.length !== 1) problems.push(`expected one mode worker chunk, found ${String(workers.length)}`);
const LIBRARIES: Record<string, string> = {
  jose: 'JWSSignatureVerificationFailed',
  yaml: 'YAMLParseError',
  'smol-toml': 'document contains an unsafe property',
  'fast-xml-parser': 'Start tag expected.',
  'lossless-json': 'LosslessNumber',
  papaparse: 'Unable to auto-detect delimiting character',
  diff: 'No newline at end of file',
  'sql-formatter': 'Parse error: Invalid SQL',
  '@noble/hashes': 'digest() was already called',
  bcryptjs: 'Illegal number of rounds (4-31)',
  '@scure/bip39': 'Wordlist: expected array of 2048 strings',
  otpauth: 'Return value must be at least 19 bytes',
  '@zxcvbn-ts/core': 'graph adjacency must be a string or null',
  '@zxcvbn-ts/language-en': 'Straight rows of keys on your keyboard are easy to guess.',
  'ipaddr.js': 'ipaddr: ipv4 octet count should be 4',
  // A row of the MAC vendor table (packages/core/src/mac/oui.generated.ts), which only the lookup mode loads.
  'oui-data': '\tFIBRONICS LTD.',
  // The first of change-case's word-splitting expressions, and the first of slugify's default replacements (it is
  // written with the spaces that make it a separate word, which no dictionary word list carries).
  'change-case': '([\\p{Ll}\\d])(\\p{Lu})',
  '@sindresorhus/slugify': ' unicorn ',
  figlet: 'Invalid font file: missing header',
  'lorem-ipsum': 'Minimum number of sentences per paragraph',
  bowser: 'UserAgent should be a string',
  // culori brings no message of its own; its table of the CSS colour names is in no other library.
  culori: 'lightgoldenrodyellow',
  cronstrue: 'Expression contains invalid values',
  mathjs: 'Factory, Object, or Array expected',
  uqr: 'uqr only supports encoding string and binary data',
  // The splice buffer micromark's subtokenizer allocates; micromark-extension-gfm brings no message of its own.
  micromark: 'in a splice buffer of size',
  // The footnote section of the GFM HTML extension, which writes `data-footnotes` and nothing else does.
  'micromark-extension-gfm': 'data-footnotes',
  ibantools: 'QRIBANNotAllowed',
  'email-normalizer': 'Invalid email',
  // The max metadata, the only set that knows number types (see PHONE_METADATA in bundleChecks.ts).
  'libphonenumber-js': PHONE_METADATA.max,
  // A type that only the mime-db database holds. The database is a chunk of its own, fetched when a MIME lookup first
  // runs.
  'mime-db': 'application/vnd.3gpp.mcptt-info+xml',
  // The schema-check error every pkijs class throws, and asn1js's error for a truncated encoding.
  pkijs: "Object's schema was not verified against input data for",
  asn1js: 'End of input reached before message was fully decoded',
};
for (const problem of forbiddenLibraries(NEVER_SHIPPED, jsText)) problems.push(problem);
const workerChunks = reachableChunks(workers, jsText);
// micromark's `browser` entity decoder builds its table from a DOM element when the module loads, which throws in a
// worker (see entitiesWithoutDom in astro.config.ts).
for (const file of workerChunks)
  if (/createElement\(["'`]i["'`]\)/.test(jsText.get(file) ?? ''))
    problems.push(`${file} holds the DOM-based entity decoder, which cannot load in a worker`);
for (const problem of librariesOutside(LIBRARIES, jsText, workerChunks)) problems.push(problem);
for (const problem of phoneMetadataCopies(jsText)) problems.push(problem);
// The static build serves these libraries to browsers, so each must be in its notice, with its licence text; so are
// the packages whose code arrives without a module id (no marker can find those, so they are named directly).
const noticePath = join(dir, 'THIRD_PARTY_LICENSES.txt');
const notice = existsSync(noticePath) ? readFileSync(noticePath, 'utf8') : undefined;
// The editor of the rich-text tool runs on the main thread, so it is in no worker chunk and has no LIBRARIES marker;
// its packages are named here, and EDITOR_MARKERS below keep its code in the tool's own chunk.
const EDITOR_PACKAGES = [
  '@tiptap/core',
  '@tiptap/starter-kit',
  'prosemirror-model',
  'prosemirror-state',
  'prosemirror-view',
  'prosemirror-transform',
];
for (const problem of noticeProblems(notice, [
  ...Object.keys(LIBRARIES),
  'unicode-emoji-json',
  ...EDITOR_PACKAGES,
  ...ASSET_PACKAGES,
]))
  problems.push(problem);
// The MAC vendor table (1.6 MB) is fetched by a dynamic import when a lookup runs; a static import would make the
// generator download it too.
for (const [file, code] of jsText)
  if (/(?:from|import)\s*["'`]\.\/oui\.generated-[\w-]+\.js["'`]/.test(code))
    problems.push(`${file} imports the MAC vendor table statically`);
// The 20 FIGlet fonts are chunks of their own, fetched by the worker when someone draws with them. No chunk may
// import one statically (the mode would download all of them), and no chunk the main thread loads may name one.
const fontChunks = [...jsText].filter(([, code]) => code.includes('flf2a')).map(([file]) => file);
if (fontChunks.length !== 20) problems.push(`expected 20 FIGlet font chunks, found ${String(fontChunks.length)}`);
for (const font of fontChunks) {
  const name = font.slice('_astro/'.length);
  for (const [file, code] of jsText) {
    if (file === font) continue;
    if (new RegExp(`(?:from|import)\\s*["'\`]\\./${name.replaceAll('.', '\\.')}["'\`]`).test(code))
      problems.push(`${file} imports the FIGlet font chunk ${font} statically`);
    if (code.includes(name) && !workerChunks.has(file)) problems.push(`${file} loads the FIGlet font chunk ${font}`);
  }
}
const uiChunks = toolUiChunks(jsText);
// The emoji data (about 1,900 entries) is a chunk of its own that only the emoji picker's UI chunk imports, when the
// page has loaded; no other page may fetch or preload it.
const pageHtml = new Map(htmlFiles.map((f) => [f, readFileSync(join(dir, f), 'utf8')]));
for (const problem of dataChunkProblems(
  'unicode-emoji-json',
  EMOJI_DATA_MARKER,
  jsText,
  pageHtml,
  uiChunks.get('emoji'),
))
  problems.push(problem);
// Tiptap and ProseMirror (a few hundred KiB) belong to the rich-text page alone: its UI chunk, or a chunk only that
// one reaches, holds them, and no other chunk or page names such a chunk.
for (const [name, marker] of Object.entries(EDITOR_MARKERS))
  for (const problem of uiOnlyLibraryProblems(name, marker, jsText, pageHtml, uiChunks.get('rich-text')))
    problems.push(problem);
// A tool with a UI.svelte has its own chunk (src/tools/index.test.ts keeps TOOL_UIS in step with those files); the
// others render through the shared form chunk.
const toolsDir = join(import.meta.dirname, '..', 'src', 'tools');
for (const tool of registry.tools)
  if (existsSync(join(toolsDir, tool.slug, 'UI.svelte')) && !uiChunks.has(tool.slug))
    problems.push(`no UI chunk found for ${tool.slug} (loader layout changed?)`);
const formChunk = formToolChunk(jsText);
if (!formChunk) problems.push('no chunk of the generic form UI found (loader layout changed?)');

// --- Sizes ---------------------------------------------------------------------------------------------------
function sizeOf(file: string): { raw: number; gzip: number } {
  const body = readFileSync(join(dir, file));
  return { raw: body.byteLength, gzip: gzipSync(body).byteLength };
}

/** A page's JS: its script and island URLs plus every chunk they import statically, transitively. */
function jsClosure(urls: string[]): string[] {
  const seen = new Set<string>();
  const queue = urls.filter((u) => u.startsWith(`${base}/`)).map((u) => u.slice(base.length + 1));
  while (queue.length > 0) {
    const file = queue.pop();
    if (file === undefined) break;
    if (seen.has(file) || !file.endsWith('.js')) continue;
    seen.add(file);
    const code = readFileSync(join(dir, file), 'utf8');
    for (const [, imported] of code.matchAll(/(?:from|import)\s*["']\.\/([^"']+\.js)["']/g))
      if (imported) queue.push(join('_astro', imported));
  }
  return [...seen].sort();
}

const kb = (n: number): string => `${(n / 1024).toFixed(1)} KiB`;
console.log(`[check-build] ${dir} (base "${base}")`);
console.log(
  `  pages: ${String(htmlFiles.length)} HTML (home en+de, 404, ${String(toolPages.length)} tool pages, ${String(aliasFiles.length)} alias pages)`,
);
const inline = [...reports.values()].reduce((sum, r) => sum + r.inlineScripts, 0);
console.log(`  inline scripts across all pages: ${String(inline)} (each covered by a CSP hash)`);
console.log('  JS chunks (raw / gzip):');
for (const file of files.filter((f) => f.endsWith('.js') && f.startsWith('_astro/'))) {
  const { raw, gzip } = sizeOf(file);
  console.log(`    ${file.padEnd(60)} ${kb(raw).padStart(10)} ${kb(gzip).padStart(10)}`);
}
const home = reports.get('index.html');
const homeJs = jsClosure(home?.scriptUrls ?? []);
const homeTotals = homeJs
  .map(sizeOf)
  .reduce((a, b) => ({ raw: a.raw + b.raw, gzip: a.gzip + b.gzip }), { raw: 0, gzip: 0 });
console.log(`  home page JS (all islands, transitively): ${kb(homeTotals.raw)} raw, ${kb(homeTotals.gzip)} gzip`);
for (const file of homeJs) console.log(`    ${file}`);
// Tool pages load the loader island initially; the tool UI, the worker and the manifests are lazy chunks.
const toolPageJs = jsClosure(reports.get('codec.html')?.scriptUrls ?? []);
console.log('  codec.html initial JS (before the lazy tool chunk):');
for (const file of toolPageJs) console.log(`    ${file}`);
const lazyOnly = new Set([...workerChunks, ...uiChunks.values(), ...(formChunk ? [formChunk] : [])]);
for (const [page, closure] of [
  ['index.html', homeJs],
  ['codec.html', toolPageJs],
] as const)
  for (const file of closure) if (lazyOnly.has(file)) problems.push(`${page} loads the tool chunk ${file} initially`);
console.log('  tool UI chunks (gzip):');
for (const [slug, file] of [...uiChunks].sort(([a], [b]) => a.localeCompare(b)))
  console.log(`    ${slug.padEnd(20)} ${file.padEnd(40)} ${kb(sizeOf(file).gzip).padStart(10)}`);
if (formChunk) {
  const formTools = registry.tools.filter((tool) => !uiChunks.has(tool.slug)).map((tool) => tool.slug);
  console.log(`    ${'(form)'.padEnd(20)} ${formChunk.padEnd(40)} ${kb(sizeOf(formChunk).gzip).padStart(10)}`);
  console.log(`      used by: ${formTools.length > 0 ? formTools.join(', ') : '(no tool yet)'}`);
}
const emojiData = [...jsText].find(([, code]) => code.includes(EMOJI_DATA_MARKER))?.[0];
if (emojiData) {
  const { raw, gzip } = sizeOf(emojiData);
  console.log(`  emoji data chunk (loaded by the emoji picker only): ${emojiData}, ${kb(raw)} raw, ${kb(gzip)} gzip`);
}
const editorCarriers = [...jsText]
  .filter(([, code]) => Object.values(EDITOR_MARKERS).some((marker) => code.includes(marker)))
  .map(([file]) => file);
if (editorCarriers.length > 0) {
  const total = editorCarriers.map(sizeOf).reduce((a, b) => ({ raw: a.raw + b.raw, gzip: a.gzip + b.gzip }), {
    raw: 0,
    gzip: 0,
  });
  console.log(
    `  editor chunks (loaded by the rich-text page only): ${editorCarriers.join(', ')}, ${kb(total.raw)} raw, ${kb(total.gzip)} gzip`,
  );
}
console.log('  worker chunks (gzip):');
for (const file of [...workerChunks].sort())
  console.log(`    ${file.padEnd(61)} ${kb(sizeOf(file).gzip).padStart(10)}`);
console.log(`  mode worker: ${workers.join(', ')}`);
const total = files.reduce((sum, f) => sum + statSync(join(dir, f)).size, 0);
console.log(`  dist total: ${kb(total)} in ${String(files.length)} files`);
console.log(`  CSP (index.html): ${home?.policy ?? '(none)'}`);

if (problems.length > 0) {
  console.error(`[check-build] FAILED with ${String(problems.length)} problem(s):`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log('[check-build] OK');
