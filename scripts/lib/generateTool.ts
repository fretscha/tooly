// Erasable TypeScript run by Node's type stripping. The core is injectable (root, file system) so tests can run it
// against a temporary workspace; nothing in here reads process.cwd() or the environment.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
// Relative on purpose: the repo root is not a workspace package. The runtime list keeps one source of categories.
import { CATEGORIES } from '../../packages/tools/src/contract.ts';
import { templates, type TemplateVars } from './toolTemplates.ts';

export const RESERVED_SLUGS = ['api', 'internal', 'de', 'en', 'config', '404', 'index', '_astro'] as const;
export const MAX_SLUG_LENGTH = 40;
const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const PRINT_WIDTH = 120;
const DE_MARKER = '[TODO de] ';

export class GenerateToolError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'GenerateToolError';
  }
}

export interface FileIo {
  exists(path: string): boolean;
  mkdir(path: string): void;
  /** 'wx' fails when the file exists, so a create can never overwrite. */
  writeFile(path: string, content: string, flag: 'wx' | 'w'): void;
  readFile(path: string): string;
  remove(path: string): void;
}

export const nodeIo: FileIo = {
  exists: (path) => existsSync(path),
  mkdir: (path) => {
    mkdirSync(path);
  },
  writeFile: (path, content, flag) => {
    writeFileSync(path, content, { flag });
  },
  readFile: (path) => readFileSync(path, 'utf8'),
  remove: (path) => {
    rmSync(path, { recursive: true, force: true });
  },
};

export interface GenerateOptions {
  root: string;
  slug: string;
  category: string;
  server: boolean;
  io?: FileIo;
}

export interface GenerateResult {
  /** Paths relative to the root, with forward slashes. */
  created: string[];
  modified: string[];
}

const TOOLS_DIR = 'packages/tools/src/tools';
const TOOLS_INDEX = 'packages/tools/src/index.ts';
const CORE_INDEX = 'packages/core/src/index.ts';
const WEB_INDEX = 'apps/web/src/tools/index.ts';
const EN_MESSAGES = 'apps/web/messages/en.json';
const DE_MESSAGES = 'apps/web/messages/de.json';

/** `file-base64` -> `fileBase64`; a leading digit gets a prefix because identifiers cannot start with one. */
export function camelCase(slug: string): string {
  const [first = '', ...rest] = slug.split('-');
  const camel = first + rest.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('');
  return /^[0-9]/.test(camel) ? `x${camel}` : camel;
}

function title(slug: string): string {
  const words = slug.split('-').join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function validateSlug(slug: string): void {
  // Before the pattern check: "_astro" is reserved, and the more specific message helps more.
  if ((RESERVED_SLUGS as readonly string[]).includes(slug)) {
    throw new GenerateToolError(`slug "${slug}" is reserved (${RESERVED_SLUGS.join(', ')}); choose another name`);
  }
  if (slug.length > MAX_SLUG_LENGTH || !SLUG_PATTERN.test(slug)) {
    throw new GenerateToolError(
      `invalid slug "${slug}": use lowercase letters, digits and single hyphens (kebab-case), at most ${String(MAX_SLUG_LENGTH)} characters`,
    );
  }
}

function validateCategory(category: string): void {
  if (!(CATEGORIES as readonly string[]).includes(category)) {
    throw new GenerateToolError(`unknown category "${category}"; valid categories: ${CATEGORIES.join(', ')}`);
  }
}

/** A single specifier never wraps in Prettier, however long the line gets. */
function namedStatement(keyword: 'import' | 'export', name: string, from: string): string {
  return `${keyword} { ${name} } from '${from}';`;
}

function anchorError(file: string, what: string): GenerateToolError {
  return new GenerateToolError(
    `anchor not found in ${file}: expected ${what}. The file layout changed; update scripts/lib/generateTool.ts or register the tool by hand.`,
  );
}

/** Inserts `block` before the first existing item that sorts after `key`, else after the last one. */
function insertSorted(
  source: string,
  items: Array<{ key: string; start: number; end: number }>,
  key: string,
  block: string,
): string {
  const next = items.find((item) => item.key > key);
  if (next) return `${source.slice(0, next.start)}${block}\n${source.slice(next.start)}`;
  const last = items[items.length - 1];
  if (!last) throw new Error('insertSorted needs at least one item');
  return `${source.slice(0, last.end)}\n${block}${source.slice(last.end)}`;
}

const TOOLS_IMPORT =
  /^(?:import \{ (\w+) \} from '\.\/tools\/([^/']+)\/tool\.ts';|import \{\n {2}(\w+),\n\} from '\.\/tools\/([^/']+)\/tool\.ts';)$/gm;
const TOOLS_ARRAY = /^const tools: ToolDef\[\] = \[([^\]]*)\];$/m;

export function addToolsIndexEntry(source: string, slug: string): string {
  const ident = `${camelCase(slug)}Tool`;
  const imports = [...source.matchAll(TOOLS_IMPORT)].map((match) => ({
    key: match[2] ?? '',
    start: match.index,
    end: match.index + match[0].length,
  }));
  if (imports.length === 0)
    throw anchorError(TOOLS_INDEX, "imports of the form import { xTool } from './tools/x/tool.ts';");
  const arrayMatch = TOOLS_ARRAY.exec(source);
  if (!arrayMatch) throw anchorError(TOOLS_INDEX, 'the line "const tools: ToolDef[] = [...];"');

  let result = source;
  const entries = (arrayMatch[1] ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
  // The array first: it sits below the imports, so editing it does not shift the import offsets.
  if (!entries.includes(ident)) {
    const index = entries.findIndex((entry) => entry > ident);
    entries.splice(index === -1 ? entries.length : index, 0, ident);
    const oneLine = `const tools: ToolDef[] = [${entries.join(', ')}];`;
    const text =
      oneLine.length <= PRINT_WIDTH
        ? oneLine
        : `const tools: ToolDef[] = [\n${entries.map((entry) => `  ${entry},\n`).join('')}];`;
    result = result.slice(0, arrayMatch.index) + text + result.slice(arrayMatch.index + arrayMatch[0].length);
  }
  if (!imports.some((item) => item.key === slug)) {
    result = insertSorted(result, imports, slug, namedStatement('import', ident, `./tools/${slug}/tool.ts`));
  }
  return result;
}

const WEB_ENTRY = /^ {2}(?:'[^']+'|[A-Za-z_$][\w$]*): \(\) => import\('\.\/([^/']+)\/UI\.svelte'\),$/gm;

export function addWebIndexEntry(source: string, slug: string): string {
  if (!source.includes('export const TOOL_UIS')) throw anchorError(WEB_INDEX, 'the "export const TOOL_UIS" map');
  const entries = [...source.matchAll(WEB_ENTRY)].map((match) => ({
    key: match[1] ?? '',
    start: match.index,
    end: match.index + match[0].length,
  }));
  if (entries.length === 0) {
    throw anchorError(WEB_INDEX, "entries of the form 'x': () => import('./x/UI.svelte'),");
  }
  if (entries.some((entry) => entry.key === slug)) return source;
  // Prettier unquotes keys that are valid identifiers and keeps the rest quoted.
  const key = /^[A-Za-z_$][\w$]*$/.test(slug) ? slug : `'${slug}'`;
  return insertSorted(source, entries, slug, `  ${key}: () => import('./${slug}/UI.svelte'),`);
}

export function addCoreIndexEntry(source: string, slug: string): string {
  if (!/^export /m.test(source)) throw anchorError(CORE_INDEX, 'at least one export line');
  const from = `./${slug}/${slug}.ts`;
  if (source.includes(`'${from}'`)) return source;
  const line = namedStatement('export', camelCase(slug), from);
  return `${source}${source.endsWith('\n') ? '' : '\n'}${line}\n`;
}

/** Appends keys to a flat message catalogue as text so the file's existing formatting is untouched. */
export function addMessages(source: string, file: string, messages: Record<string, string>): string {
  if (!source.endsWith('\n}\n')) throw anchorError(file, 'a flat JSON object that ends with "\\n}\\n"');
  let existing: Record<string, unknown>;
  try {
    existing = JSON.parse(source) as Record<string, unknown>;
  } catch (error) {
    throw new GenerateToolError(`${file} is not valid JSON`, { cause: error });
  }
  const duplicates = Object.keys(messages).filter((key) => Object.hasOwn(existing, key));
  if (duplicates.length > 0) {
    throw new GenerateToolError(`${file} already exists with the message keys ${duplicates.join(', ')}`);
  }
  const lines = Object.entries(messages).map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)}`);
  return `${source.slice(0, -'\n}\n'.length)},\n${lines.join(',\n')}\n}\n`;
}

/** Slugs of the tools and aliases already in the workspace, read from the manifests on disk. */
function existingSlugs(io: FileIo, toolsDir: string): { tools: string[]; aliases: Map<string, string> } {
  let tools: string[];
  try {
    tools = readdirSync(toolsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch (error) {
    throw new GenerateToolError(`cannot read ${toolsDir}: is --root the tooly workspace?`, { cause: error });
  }
  const aliases = new Map<string, string>();
  for (const tool of tools) {
    const manifest = join(toolsDir, tool, 'tool.ts');
    if (!io.exists(manifest)) continue;
    for (const match of io.readFile(manifest).matchAll(/\{\s*slug:\s*'([^']+)',\s*mode:/g)) {
      aliases.set(match[1] ?? '', tool);
    }
  }
  return { tools, aliases };
}

interface Plan {
  create: Array<{ segments: string[]; content: string }>;
  edit: Array<{ segments: string[]; content: string }>;
}

function plan(options: GenerateOptions, io: FileIo): Plan {
  const { root, slug, category, server } = options;
  validateSlug(slug);
  validateCategory(category);

  const { tools, aliases } = existingSlugs(io, join(root, ...TOOLS_DIR.split('/')));
  if (tools.includes(slug)) throw new GenerateToolError(`tool "${slug}" already exists`);
  const owner = aliases.get(slug);
  if (owner !== undefined) throw new GenerateToolError(`slug "${slug}" is already an alias of the tool "${owner}"`);

  const ident = camelCase(slug);
  const vars: TemplateVars = {
    slug,
    ident,
    name: title(slug),
    messageId: slug.replaceAll('-', '_'),
    category,
  };
  const set = server ? templates.server : templates.browser;
  const create = [
    { segments: ['packages', 'core', 'src', slug, `${slug}.ts`], content: set.core(vars) },
    { segments: ['packages', 'core', 'src', slug, `${slug}.test.ts`], content: set.coreTest(vars) },
    { segments: [...TOOLS_DIR.split('/'), slug, 'tool.ts'], content: set.tool(vars) },
    { segments: [...TOOLS_DIR.split('/'), slug, 'tool.test.ts'], content: set.toolTest(vars) },
    { segments: ['apps', 'web', 'src', 'tools', slug, 'UI.svelte'], content: set.ui(vars) },
    { segments: ['apps', 'web', 'src', 'tools', slug, 'UI.test.ts'], content: set.uiTest(vars) },
  ];
  // The directories count too: an empty leftover directory would otherwise be silently adopted.
  const targets = [
    ...create.map((file) => file.segments),
    ['packages', 'core', 'src', slug],
    [...TOOLS_DIR.split('/'), slug],
    ['apps', 'web', 'src', 'tools', slug],
  ];
  for (const segments of targets) {
    if (io.exists(join(root, ...segments))) throw new GenerateToolError(`${segments.join('/')} already exists`);
  }

  const english = set.messages(vars);
  const german = Object.fromEntries(Object.entries(english).map(([key, value]) => [key, `${DE_MARKER}${value}`]));
  const transforms: Array<[string, (source: string) => string]> = [
    [TOOLS_INDEX, (source) => addToolsIndexEntry(source, slug)],
    [CORE_INDEX, (source) => addCoreIndexEntry(source, slug)],
    [WEB_INDEX, (source) => addWebIndexEntry(source, slug)],
    [EN_MESSAGES, (source) => addMessages(source, EN_MESSAGES, english)],
    [DE_MESSAGES, (source) => addMessages(source, DE_MESSAGES, german)],
  ];
  const edit = transforms.map(([file, transform]) => {
    const path = join(root, ...file.split('/'));
    let source: string;
    try {
      source = io.readFile(path);
    } catch (error) {
      throw new GenerateToolError(`cannot read ${file}: is --root the tooly workspace?`, { cause: error });
    }
    return { segments: file.split('/'), content: transform(source) };
  });
  return { create, edit };
}

/**
 * Validates and renders everything first, then writes. A failure while writing removes what this run created and
 * restores the edited files, so a half-generated tool never stays behind.
 */
export function generateTool(options: GenerateOptions): GenerateResult {
  const io = options.io ?? nodeIo;
  const { create, edit } = plan(options, io);
  const createdFiles: string[] = [];
  const createdDirs: string[] = [];
  const originals = new Map<string, string>();
  try {
    for (const file of create) {
      // Create each missing ancestor one level at a time so rollback knows exactly which directories are ours.
      let dir = options.root;
      for (const segment of file.segments.slice(0, -1)) {
        dir = join(dir, segment);
        if (!io.exists(dir)) {
          io.mkdir(dir);
          createdDirs.push(dir);
        }
      }
      const path = join(options.root, ...file.segments);
      io.writeFile(path, file.content, 'wx');
      createdFiles.push(path);
    }
    for (const file of edit) {
      const path = join(options.root, ...file.segments);
      originals.set(path, io.readFile(path));
      io.writeFile(path, file.content, 'w');
    }
  } catch (error) {
    const failures: string[] = [];
    for (const [path, content] of originals) {
      try {
        io.writeFile(path, content, 'w');
      } catch (restoreError) {
        failures.push(
          `could not restore ${path}: ${restoreError instanceof Error ? restoreError.message : String(restoreError)}`,
        );
      }
    }
    for (const path of [...createdFiles, ...createdDirs.reverse()]) {
      try {
        io.remove(path);
      } catch (removeError) {
        failures.push(
          `could not remove ${path}: ${removeError instanceof Error ? removeError.message : String(removeError)}`,
        );
      }
    }
    const reason = error instanceof Error ? error.message : String(error);
    const outcome =
      failures.length === 0
        ? 'everything this run wrote was rolled back'
        : `rollback incomplete: ${failures.join('; ')}`;
    throw new GenerateToolError(`writing the tool failed (${reason}); ${outcome}`, { cause: error });
  }
  return {
    created: create.map((file) => file.segments.join('/')),
    modified: edit.map((file) => file.segments.join('/')),
  };
}
