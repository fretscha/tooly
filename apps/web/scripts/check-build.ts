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
import { PLACEHOLDER, checkCss, checkHtml, type HtmlReport } from './htmlChecks.ts';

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
  const report = checkHtml(readFileSync(join(dir, file), 'utf8'));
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
const total = files.reduce((sum, f) => sum + statSync(join(dir, f)).size, 0);
console.log(`  dist total: ${kb(total)} in ${String(files.length)} files`);
console.log(`  CSP (index.html): ${home?.policy ?? '(none)'}`);

if (problems.length > 0) {
  console.error(`[check-build] FAILED with ${String(problems.length)} problem(s):`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log('[check-build] OK');
