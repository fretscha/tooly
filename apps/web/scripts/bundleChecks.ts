/**
 * Pure checks over the built JS chunks (paths like `_astro/x.js` mapped to their code), used by check-build.ts.
 * They read minified Vite output, so the patterns match its shapes: `from"./x.js"`, `import"./x.js"` and
 * dynamic `import(\`./x.js\`)`.
 */

const RELATIVE_IMPORT = /(?:from|import)\s*\(?\s*["'`]\.\/([^"'`]+\.js)["'`]/g;
// A loader entry of the TOOL_UIS map: `codec:()=>M(()=>import(\`./UI.x.js\`)` or `"file-base64":()=>…`.
const TOOL_UI_LOADER = /(?:"([a-z0-9-]+)"|([a-z0-9]+)):\(\)=>[\w$]+\(\(\)=>import\(`\.\/(UI\.[\w-]+\.js)`\)/g;

/** Every chunk the entries import, statically or dynamically, transitively (the entries included). */
export function reachableChunks(entries: string[], chunks: ReadonlyMap<string, string>): Set<string> {
  const seen = new Set<string>();
  const queue = [...entries];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const [, imported] of (chunks.get(file) ?? '').matchAll(RELATIVE_IMPORT))
      if (imported) queue.push(`_astro/${imported}`);
  }
  return seen;
}

/**
 * Problems for each library whose marker appears in a chunk outside `allowed`, or nowhere at all. Libraries belong
 * to the worker: a copy anywhere else is a second download of the same code.
 */
export function librariesOutside(
  markers: Record<string, string>,
  chunks: ReadonlyMap<string, string>,
  allowed: ReadonlySet<string>,
): string[] {
  const problems: string[] = [];
  for (const [name, marker] of Object.entries(markers)) {
    const carriers = [...chunks].filter(([, code]) => code.includes(marker)).map(([file]) => file);
    if (carriers.length === 0) problems.push(`${name} was not found in any chunk (marker changed?)`);
    for (const file of carriers)
      if (!allowed.has(file)) problems.push(`${name} is in ${file}, which the worker entry does not reach`);
  }
  return problems;
}

/**
 * libphonenumber-js ships three metadata sets (min, mobile, max) and the tool needs max, the only one that knows
 * number types. min and mobile hold nothing that max lacks, so no string tells them apart from a copy of max; what can
 * be checked is that max is there (`max`, a string only it holds: a build with another set fails the marker check) and
 * that the strings all three share occur once in the whole build (`shared`: a second set would repeat it).
 * bundleChecks.test.ts checks both against the installed library.
 */
export const PHONE_METADATA = {
  max: '96(?:0[12]|2[16-8]|3(?:08|[14]5|[23]|66)|4(?:0|80)|5[01]|6[89]|86|9[19])',
  shared: '9(?:2(?:2[024-9]|3[0-59]|47|6[245]|9[02-8])|3(?:3[28]|4[03-9]|5[2-46-8]|7[1-578]|8[2-9]))',
};

/** A problem unless the metadata every libphonenumber-js set holds appears exactly once in all the chunks together. */
export function phoneMetadataCopies(chunks: ReadonlyMap<string, string>): string[] {
  let copies = 0;
  for (const code of chunks.values()) copies += code.split(PHONE_METADATA.shared).length - 1;
  return copies === 1
    ? []
    : [
        `the libphonenumber-js metadata is in the build ${String(copies)} times (only the max metadata, once, may ship)`,
      ];
}

/**
 * Code that must be in no chunk at all. argparse (Python-2.0) is sql-formatter's CLI-only dependency; its licence is
 * excepted on that basis. The marker is an error text from argparse.js that no other library here carries
 * (bundleChecks.test.ts checks it against the installed argparse).
 */
export const NEVER_SHIPPED: Readonly<Record<string, string>> = {
  argparse: 'unrecognized arguments: %s',
  // figlet's command-line dependency; the library itself is used through its browser entry, which does not load it.
  // The code is one of commander's own error codes (bundleChecks.test.ts checks it against the installed commander).
  commander: 'commander.invalidArgument',
  // email-normalizer declares the TypeScript compiler as a dependency (Apache-2.0, 23 MB installed) but its code never
  // imports it. A diagnostic of the compiler's parser that no other library here carries
  // (bundleChecks.test.ts checks it against the installed typescript).
  typescript: "A 'return' statement can only be used within a function body",
  // The seeded test generator (packages/tools/src/testing.ts) must not reach production. A minifier drops its name
  // and prints the increment constant 0x6d2b79f5 as a decimal, so both are looked for.
  mulberry32: 'mulberry32',
  'mulberry32 increment': '1831565813',
  // cronstrue's German locale (bundleChecks.test.ts checks it against the installed file). The default entry is English
  // only; the `cronstrue/i18n` entry would bundle all 40 or so locales, and one word of a locale stands for them all.
  'cronstrue locales': 'Jede Minute zwischen %s und %s',
};

/**
 * Problems for each library whose marker appears in any chunk at all. For code that must not ship anywhere in the
 * browser, such as a dependency that is licensed only for build-time use.
 */
export function forbiddenLibraries(markers: Record<string, string>, chunks: ReadonlyMap<string, string>): string[] {
  // An empty scan would pass for any marker, for example after the build's output layout changed.
  if (chunks.size === 0) return ['no chunks were scanned for forbidden libraries'];
  const problems: string[] = [];
  for (const [name, marker] of Object.entries(markers))
    for (const [file, code] of chunks)
      if (code.includes(marker)) problems.push(`${name} is in ${file}, which must never ship`);
  return problems;
}

/** Tool slug to the UI chunk its loader imports, read from the TOOL_UIS map in whichever chunk holds it. */
export function toolUiChunks(chunks: ReadonlyMap<string, string>): Map<string, string> {
  const result = new Map<string, string>();
  for (const code of chunks.values())
    for (const [, quoted, bare, file] of code.matchAll(TOOL_UI_LOADER)) {
      const slug = quoted ?? bare;
      if (slug && file) result.set(slug, `_astro/${file}`);
    }
  return result;
}

const FORM_TOOL_LOADER = /import\(`\.\/(FormTool\.[\w-]+\.js)`\)/;

/** The chunk of the generic form UI (components/FormTool.svelte), which every tool without its own UI loads. */
export function formToolChunk(chunks: ReadonlyMap<string, string>): string | undefined {
  for (const code of chunks.values()) {
    const file = FORM_TOOL_LOADER.exec(code)?.[1];
    if (file) return `_astro/${file}`;
  }
  return undefined;
}

const NOTICE = 'THIRD_PARTY_LICENSES.txt';
// The rule above and below each section title in the notice (scripts/lib/licenses/licenses.ts).
const NOTICE_RULE = `\n${'-'.repeat(78)}\n`;
const PACKAGE_TITLE = /^((?:@[^/\s]+\/)?[^@\s]+)@\S+ \(/;

/**
 * Problems of the web build's third-party notice: missing, a library of the build (a LIBRARIES name) without a section
 * of its own, or a package section without licence text. A one-line body counts as none: it is a licence name, such as
 * the "MIT OR MPL-2.0" that one package ships as its LICENSE file, not the terms.
 */
export function noticeProblems(notice: string | undefined, libraries: readonly string[]): string[] {
  if (notice === undefined) return [`${NOTICE} is missing`];
  const parts = notice.split(NOTICE_RULE);
  const sections: Array<{ title: string; body: string }> = [];
  for (let i = 1; i < parts.length; i += 2) sections.push({ title: parts[i] ?? '', body: parts[i + 1] ?? '' });
  const packages = sections.filter((s) => PACKAGE_TITLE.test(s.title));
  if (packages.length === 0) return [`${NOTICE} names no package`];
  const problems: string[] = [];
  for (const name of libraries)
    if (!sections.some((s) => s.title.startsWith(`${name}@`) || s.title.startsWith(`${name} (`)))
      problems.push(`${name} is not named in ${NOTICE}`);
  for (const { title, body } of packages) {
    const licence = body.split('\n\nNOTICE file:\n')[0] ?? '';
    if (licence.split('\n').filter((line) => line.trim() !== '').length < 2)
      problems.push(`${NOTICE} names ${title.split(' ')[0] ?? title} without licence text`);
  }
  return problems;
}

/** A string only the emoji data holds (the slug of one entry of unicode-emoji-json's grouped file). */
export const EMOJI_DATA_MARKER = 'grinning_face_with_big_eyes';

/**
 * Problems of a data file that one tool's page loads by a dynamic import and nobody else may: its marker must be in
 * exactly one chunk, which only the tool's UI chunk (`uiChunk`) references, and no page names it.
 */
export function dataChunkProblems(
  label: string,
  marker: string,
  chunks: ReadonlyMap<string, string>,
  pages: ReadonlyMap<string, string>,
  uiChunk: string | undefined,
): string[] {
  const carriers = [...chunks].filter(([, code]) => code.includes(marker)).map(([file]) => file);
  if (carriers.length === 0) return [`${label} was not found in any chunk (marker changed?)`];
  const [carrier] = carriers;
  if (carriers.length > 1 || carrier === undefined)
    return [`${label} is in ${String(carriers.length)} chunks, expected 1`];
  if (uiChunk === undefined) return [`${label}: the chunk of the tool UI was not found`];
  const name = carrier.slice('_astro/'.length);
  const references = (code: string): boolean => code.includes(name);
  const problems = [...chunks, ...pages]
    .filter(([file, code]) => file !== carrier && file !== uiChunk && references(code))
    .map(([file]) => `${label} (${carrier}) is referenced by ${file}`);
  const ui = chunks.get(uiChunk) ?? '';
  const imported = new RegExp(`(?:from|import)\\s*\\(?\\s*["'\`]\\./${name.replaceAll('.', '\\.')}["'\`]`).test(ui);
  if (!imported) problems.push(`${label} (${carrier}) is not imported by ${uiChunk}`);
  return problems;
}

/**
 * A string from each of the editor libraries of the rich-text tool: an error text of Tiptap's core and one of
 * ProseMirror's state module (bundleChecks.test.ts checks both against the installed packages).
 */
export const EDITOR_MARKERS: Readonly<Record<string, string>> = {
  tiptap: '[tiptap error]',
  prosemirror: 'Applying a mismatched transaction',
};

/**
 * Problems of a library that only one tool's UI chunk may bring to a page: every chunk that holds its marker must be
 * the UI chunk or one it reaches, and no chunk or page outside that set may name such a chunk. Another tool's page
 * would otherwise download the editor too.
 */
export function uiOnlyLibraryProblems(
  label: string,
  marker: string,
  chunks: ReadonlyMap<string, string>,
  pages: ReadonlyMap<string, string>,
  uiChunk: string | undefined,
): string[] {
  const carriers = [...chunks].filter(([, code]) => code.includes(marker)).map(([file]) => file);
  if (carriers.length === 0) return [`${label} was not found in any chunk (marker changed?)`];
  if (uiChunk === undefined) return [`${label}: the chunk of the tool UI was not found`];
  const own = reachableChunks([uiChunk], chunks);
  const problems: string[] = [];
  for (const carrier of carriers) {
    if (!own.has(carrier)) {
      problems.push(`${label} is in ${carrier}, which ${uiChunk} does not reach`);
      continue;
    }
    // The tool loader names the UI chunk itself, so that one is exempt; any other chunk the UI reaches is not named
    // from outside the UI's own graph.
    if (carrier === uiChunk) continue;
    const name = carrier.slice('_astro/'.length);
    for (const [file, code] of [...chunks, ...pages])
      if (!own.has(file) && code.includes(name)) problems.push(`${label} (${carrier}) is referenced by ${file}`);
  }
  return problems;
}
