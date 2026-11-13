import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';
import { check, resolveConfig } from 'prettier';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  GenerateToolError,
  RESERVED_SLUGS,
  addBrowserModesEntry,
  addSpecsIndexEntry,
  addToolsIndexEntry,
  addWebIndexEntry,
  generateTool,
  type FileIo,
} from './lib/generateTool.ts';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const cliPath = join(repoRoot, 'scripts', 'new-tool.ts');

const toolsIndex = 'packages/tools/src/index.ts';
const coreIndex = 'packages/core/src/index.ts';
const webIndex = 'apps/web/src/tools/index.ts';
const specsIndex = 'apps/web/src/tools/specs.ts';
const browserModes = 'apps/web/src/lib/browserModes.ts';

let root: string;

/** A miniature workspace made of the real index and message files, so the anchors are the real ones. */
function makeWorkspace(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tooly-new-tool-'));
  for (const file of [
    toolsIndex,
    coreIndex,
    webIndex,
    specsIndex,
    browserModes,
    'apps/web/messages/en.json',
    'apps/web/messages/de.json',
  ]) {
    mkdirSync(join(dir, file, '..'), { recursive: true });
    cpSync(join(repoRoot, file), join(dir, file));
  }
  // Manifests are scanned for existing tool and alias slugs.
  cpSync(join(repoRoot, 'packages/tools/src/tools'), join(dir, 'packages/tools/src/tools'), {
    recursive: true,
    filter: (source) => !source.endsWith('.test.ts'),
  });
  return dir;
}

/** Every file and directory below `dir` with its content, to prove nothing was written. */
function snapshot(dir: string): Record<string, string> {
  const result: Record<string, string> = {};
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      const key = relative(dir, full);
      if (entry.isDirectory()) {
        result[key] = '<dir>';
        walk(full);
      } else {
        result[key] = readFileSync(full, 'utf8');
      }
    }
  };
  walk(dir);
  return result;
}

const read = (file: string): string => readFileSync(join(root, file), 'utf8');

function cli(...args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [cliPath, ...args], { encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

beforeEach(() => {
  root = makeWorkspace();
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('generateTool', () => {
  it('with --ui custom, creates the seven tool files and registers the tool in the five index files', () => {
    const result = generateTool({
      root,
      slug: 'zz-generator-fixture',
      category: 'encode',
      server: false,
      ui: 'custom',
    });
    for (const file of [
      'packages/core/src/zz-generator-fixture/zz-generator-fixture.ts',
      'packages/core/src/zz-generator-fixture/zz-generator-fixture.test.ts',
      'packages/tools/src/tools/zz-generator-fixture/schema.ts',
      'packages/tools/src/tools/zz-generator-fixture/tool.ts',
      'packages/tools/src/tools/zz-generator-fixture/tool.test.ts',
      'apps/web/src/tools/zz-generator-fixture/UI.svelte',
      'apps/web/src/tools/zz-generator-fixture/UI.test.ts',
    ]) {
      expect(statSync(join(root, file)).isFile(), file).toBe(true);
      expect(result.created).toContain(file);
    }
    expect(read(toolsIndex)).toContain(
      "import { zzGeneratorFixtureTool } from './tools/zz-generator-fixture/tool.ts';",
    );
    expect(read(toolsIndex)).toMatch(/const tools: ToolDef\[] = \[[^\]]*\bzzGeneratorFixtureTool\b/);
    expect(read(webIndex)).toContain("'zz-generator-fixture': () => import('./zz-generator-fixture/UI.svelte'),");
    expect(read(coreIndex)).toContain(
      "export { zzGeneratorFixture } from './zz-generator-fixture/zz-generator-fixture.ts';",
    );
    expect(read(specsIndex)).toContain(
      "'zz-generator-fixture': () => import('@tooly/tools/specs/zz-generator-fixture').then((m) => m.zzGeneratorFixtureSpec),",
    );
    expect(read(browserModes)).toContain(
      "'zz-generator-fixture': () => import('@tooly/tools/tools/zz-generator-fixture').then((m) => m.zzGeneratorFixtureTool),",
    );
    expect(result.modified).toEqual(
      expect.arrayContaining([toolsIndex, webIndex, coreIndex, specsIndex, browserModes]),
    );
  });

  it('by default writes no UI: the tool renders through the generic form, so it is not added to TOOL_UIS', () => {
    const before = read(webIndex);
    const result = generateTool({ root, slug: 'zz-generator-fixture', category: 'encode', server: false });
    expect(result.created).toEqual([
      'packages/core/src/zz-generator-fixture/zz-generator-fixture.ts',
      'packages/core/src/zz-generator-fixture/zz-generator-fixture.test.ts',
      'packages/tools/src/tools/zz-generator-fixture/schema.ts',
      'packages/tools/src/tools/zz-generator-fixture/tool.ts',
      'packages/tools/src/tools/zz-generator-fixture/tool.test.ts',
    ]);
    expect(existsSync(join(root, 'apps/web/src/tools/zz-generator-fixture'))).toBe(false);
    expect(read(webIndex)).toBe(before);
    expect(result.modified).not.toContain(webIndex);
    expect(read(specsIndex)).toContain("'zz-generator-fixture': () =>");
    expect(read(browserModes)).toContain("'zz-generator-fixture': () =>");
  });

  it.each([false, true])(
    'by default adds the form labels of the placeholder mode (server: %s), German marked for translation',
    (server) => {
      generateTool({ root, slug: 'zz-generator-fixture', category: 'text', server });
      const en = JSON.parse(read('apps/web/messages/en.json')) as Record<string, string>;
      const de = JSON.parse(read('apps/web/messages/de.json')) as Record<string, string>;
      for (const key of ['tool_zz_generator_fixture_field_text', 'tool_zz_generator_fixture_out_text']) {
        expect(en[key], key).toBeTypeOf('string');
        expect(de[key], key).toMatch(/^\[TODO de\] /);
      }
      // The custom server UI's own texts are not needed by the form.
      expect(en).not.toHaveProperty('tool_zz_generator_fixture_server_note');
      expect(en).not.toHaveProperty('tool_zz_generator_fixture_submit');
    },
  );

  it('with --ui custom adds no form labels', () => {
    generateTool({ root, slug: 'zz-generator-fixture', category: 'text', server: false, ui: 'custom' });
    expect(read('apps/web/messages/en.json')).not.toContain('tool_zz_generator_fixture_field_text');
  });

  it('writes the browser variant: a spec without core code, an implementation that imports core, a UI on the spec', () => {
    generateTool({ root, slug: 'zz-generator-fixture', category: 'text', server: false, ui: 'custom' });
    const schema = read('packages/tools/src/tools/zz-generator-fixture/schema.ts');
    expect(schema).toContain("runsOn: 'browser'");
    expect(schema).toContain("category: 'text'");
    expect(schema).toContain('export const zzGeneratorFixtureSpec = defineToolSpec(');
    expect(schema).not.toContain('@tooly/core');
    const manifest = read('packages/tools/src/tools/zz-generator-fixture/tool.ts');
    expect(manifest).toContain("from '@tooly/core'");
    expect(manifest).toContain("from './schema.ts'");
    expect(manifest).toContain('export const zzGeneratorFixtureTool = implementTool(');
    const ui = read('apps/web/src/tools/zz-generator-fixture/UI.svelte');
    expect(ui).toContain("from '@tooly/tools/specs/zz-generator-fixture'");
    expect(ui).not.toContain('@tooly/tools/tools/');
  });

  it('writes the server variant: runsOn server, no spec loader, and a UI that imports no spec, manifest or core', () => {
    generateTool({ root, slug: 'zz-generator-fixture', category: 'network', server: true, ui: 'custom' });
    expect(read('packages/tools/src/tools/zz-generator-fixture/schema.ts')).toContain("runsOn: 'server'");
    expect(read('packages/tools/src/tools/zz-generator-fixture/tool.ts')).toContain('implementTool(');
    expect(read(specsIndex)).not.toContain('zz-generator-fixture');
    expect(read(browserModes)).not.toContain('zz-generator-fixture');
    const ui = read('apps/web/src/tools/zz-generator-fixture/UI.svelte');
    expect(ui).not.toContain('@tooly/tools/tools/');
    expect(ui).not.toContain('@tooly/tools/specs/');
    expect(ui).not.toContain('@tooly/core');
    expect(ui).toContain('ServerBadge');
    expect(ui).toContain('tool.serverModes');
  });

  it('adds the message keys to both catalogues, marking the German text for translation', () => {
    generateTool({ root, slug: 'zz-generator-fixture', category: 'text', server: false });
    const en = JSON.parse(read('apps/web/messages/en.json')) as Record<string, string>;
    const de = JSON.parse(read('apps/web/messages/de.json')) as Record<string, string>;
    for (const key of [
      'tool_zz_generator_fixture_name',
      'tool_zz_generator_fixture_description',
      'tool_zz_generator_fixture_mode_run',
    ]) {
      expect(en[key], key).toBeTypeOf('string');
      expect(de[key], key).toMatch(/^\[TODO de\] /);
    }
    expect(Object.keys(de).sort()).toEqual(Object.keys(en).sort());
  });

  it('generates a core test that fails on purpose with "replace me"', () => {
    generateTool({ root, slug: 'zz-generator-fixture', category: 'text', server: false });
    expect(read('packages/core/src/zz-generator-fixture/zz-generator-fixture.test.ts')).toContain('replace me');
  });

  // The long slugs make the index lines wrap (two ways in specs.ts); the digit slug needs a prefixed identifier.
  it.each([
    ['zz-generator-fixture', false, 'custom'],
    ['abcdefghij-abcdefghij-abc', false, 'custom'],
    ['zz-generator-fixture', true, 'custom'],
    ['abcdefghij-abcdefghij-abcdefghij-abcdefg', false, 'custom'],
    ['abcdefghij-abcdefghij-abcdefghij-abcdefg', true, 'custom'],
    ['2fa-code', false, 'custom'],
    ['zz-generator-fixture', false, 'form'],
    ['abcdefghij-abcdefghij-abcdefghij-abcdefg', true, 'form'],
  ] as const)('leaves every edited file Prettier-clean for slug %s (server: %s, ui: %s)', async (slug, server, ui) => {
    generateTool({ root, slug, category: 'text', server, ui });
    const uiFiles =
      ui === 'custom' ? [`apps/web/src/tools/${slug}/UI.svelte`, `apps/web/src/tools/${slug}/UI.test.ts`] : [];
    for (const file of [
      `packages/core/src/${slug}/${slug}.ts`,
      `packages/core/src/${slug}/${slug}.test.ts`,
      `packages/tools/src/tools/${slug}/schema.ts`,
      `packages/tools/src/tools/${slug}/tool.ts`,
      `packages/tools/src/tools/${slug}/tool.test.ts`,
      ...uiFiles,
      toolsIndex,
      coreIndex,
      webIndex,
      specsIndex,
      browserModes,
      'apps/web/messages/en.json',
      'apps/web/messages/de.json',
    ]) {
      const reference = join(repoRoot, file);
      const config = (await resolveConfig(reference)) ?? {};
      expect(await check(read(file), { ...config, filepath: reference }), `${file} is not Prettier-clean`).toBe(true);
    }
    expect(() => {
      JSON.parse(read('apps/web/messages/en.json'));
    }).not.toThrow();
  });

  it('fails with "already exists" when the slug is generated twice, and changes nothing the second time', () => {
    generateTool({ root, slug: 'zz-generator-fixture', category: 'text', server: false });
    const before = snapshot(root);
    expect(() => generateTool({ root, slug: 'zz-generator-fixture', category: 'text', server: false })).toThrow(
      /already exists/,
    );
    expect(snapshot(root)).toEqual(before);
  });

  it('refuses a slug whose target path already exists, before writing anything', () => {
    mkdirSync(join(root, 'apps/web/src/tools/zz-generator-fixture'), { recursive: true });
    const before = snapshot(root);
    expect(() => generateTool({ root, slug: 'zz-generator-fixture', category: 'text', server: false })).toThrow(
      /already exists/,
    );
    expect(snapshot(root)).toEqual(before);
  });

  it.each(['Bad_Slug', 'UPPER', 'a--b', '-a', 'a-', '', 'a b', '../evil', 'a/b', 'x'.repeat(41)])(
    'rejects the invalid slug %j',
    (slug) => {
      const before = snapshot(root);
      expect(() => generateTool({ root, slug, category: 'text', server: false })).toThrow(GenerateToolError);
      expect(snapshot(root)).toEqual(before);
    },
  );

  it('accepts a slug of exactly 40 characters', () => {
    expect(() => generateTool({ root, slug: 'x'.repeat(40), category: 'text', server: false })).not.toThrow();
  });

  it('rejects the slug of an existing tool and of an existing alias', () => {
    expect(() => generateTool({ root, slug: 'codec', category: 'text', server: false })).toThrow(/already exists/);
    expect(() => generateTool({ root, slug: 'uuid-generator', category: 'ids', server: false })).toThrow(/alias/);
  });

  it.each(RESERVED_SLUGS)('rejects the reserved slug %s', (slug) => {
    expect(() => generateTool({ root, slug, category: 'text', server: false })).toThrow(/reserved/);
  });

  it.each(['case', 'new', 'delete', 'default', 'class', 'await', 'enum', 'let', 'static', 'interface', 'eval'])(
    'rejects the slug %s because its identifier is a reserved word',
    (slug) => {
      const before = snapshot(root);
      expect(() => generateTool({ root, slug, category: 'text', server: false })).toThrow(/reserved word/);
      expect(snapshot(root)).toEqual(before);
    },
  );

  it('rejects a slug whose identifier is already exported from the core index', () => {
    const before = snapshot(root);
    expect(() => generateTool({ root, slug: 'decode-text', category: 'text', server: false })).toThrow(
      /decodeText.*already exported/,
    );
    expect(snapshot(root)).toEqual(before);
  });

  it.each(['v', 'define-mode', 'define-tool', 'text', 'describe'])(
    'rejects the slug %s because its identifier clashes with a name the templates bind',
    (slug) => {
      const before = snapshot(root);
      expect(() => generateTool({ root, slug, category: 'text', server: false })).toThrow(/binds|clash/);
      expect(snapshot(root)).toEqual(before);
    },
  );

  it('rejects a slug whose manifest identifier (identifier plus Tool) clashes with a template name', () => {
    expect(() => generateTool({ root, slug: 'define', category: 'text', server: false })).toThrow(/defineTool/);
  });

  it('rejects a slug whose spec identifier (identifier plus Spec) clashes with a template name', () => {
    expect(() => generateTool({ root, slug: 'run-mode', category: 'text', server: false })).toThrow(/runModeSpec/);
  });

  it('detects an alias whatever the key order of the alias object', () => {
    const file = join(root, 'packages/tools/src/tools/id/schema.ts');
    writeFileSync(
      file,
      readFileSync(file, 'utf8') +
        "\nexport const extra = { aliases: [{ mode: 'x', params: { a: 'b' }, slug: 'reordered-alias' }] };\n",
    );
    expect(() => generateTool({ root, slug: 'reordered-alias', category: 'text', server: false })).toThrow(/alias/);
  });

  it('reserves healthz', () => {
    expect(RESERVED_SLUGS).toContain('healthz');
  });

  it('rejects an unknown category and names the valid ones', () => {
    const before = snapshot(root);
    expect(() => generateTool({ root, slug: 'zz-generator-fixture', category: 'nonsense', server: false })).toThrow(
      /unknown category "nonsense".*data-formats/,
    );
    expect(snapshot(root)).toEqual(before);
  });

  it('fails loudly, writing nothing, when an index anchor is missing', () => {
    const file = join(root, toolsIndex);
    writeFileSync(file, readFileSync(file, 'utf8').replace('const tools: ToolDef[] = [', 'const everything = ['));
    const before = snapshot(root);
    expect(() => generateTool({ root, slug: 'zz-generator-fixture', category: 'text', server: false })).toThrow(
      /anchor/,
    );
    expect(snapshot(root)).toEqual(before);
  });

  const failurePoints: Array<[string, (path: string, calls: number) => boolean]> = [
    ['the eighth write', (_path, calls) => calls === 8],
    ['the schema', (path) => path.endsWith('schema.ts')],
    ['the spec loader index', (path) => path.endsWith(join('tools', 'specs.ts'))],
    ['the worker loader index', (path) => path.endsWith('browserModes.ts')],
    ['the German catalogue', (path) => path.endsWith('de.json')],
  ];
  it.each(
    (['form', 'custom'] as const).flatMap((ui) =>
      failurePoints.map(([label, failsAt]) => [ui, label, failsAt] as const),
    ),
  )('(ui: %s) rolls back every file it created or edited when %s fails', (ui, _label, failsAt) => {
    const before = snapshot(root);
    let calls = 0;
    // Only the first matching write fails; the rollback then rewrites the same paths.
    let failed = false;
    const failing: FileIo = {
      mkdir: (path) => mkdirSync(path, { recursive: true }),
      writeFile: (path, content, flag) => {
        calls += 1;
        if (!failed && failsAt(path, calls)) {
          failed = true;
          throw new Error('disk full');
        }
        writeFileSync(path, content, { flag });
      },
      readFile: (path) => readFileSync(path, 'utf8'),
      listDirs: (path) =>
        readdirSync(path, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => entry.name),
      remove: (path) => {
        rmSync(path, { recursive: true, force: true });
      },
      exists: (path) => {
        try {
          statSync(path);
          return true;
        } catch {
          return false;
        }
      },
    };
    expect(() =>
      generateTool({ root, slug: 'zz-generator-fixture', category: 'text', server: false, ui, io: failing }),
    ).toThrow(/disk full.*rolled back/s);
    expect(failed).toBe(true);
    expect(snapshot(root)).toEqual(before);
  });
});

describe('index registration', () => {
  it('is idempotent and keeps entries sorted', () => {
    const source = readFileSync(join(repoRoot, toolsIndex), 'utf8');
    const once = addToolsIndexEntry(source, 'my-tool');
    expect(addToolsIndexEntry(once, 'my-tool')).toBe(once);
    expect(once.match(/myToolTool/g)).toHaveLength(2);
    expect(once.indexOf('./tools/jwt/tool.ts')).toBeLessThan(once.indexOf('./tools/my-tool/tool.ts'));
  });

  it('wraps the tool list one per line once it no longer fits in 120 columns', () => {
    const source = readFileSync(join(repoRoot, toolsIndex), 'utf8');
    const once = addToolsIndexEntry(source, 'a-rather-long-tool-slug-for-wrapping');
    expect(once).toMatch(/const tools: ToolDef\[] = \[\n {2}aRatherLongToolSlugForWrappingTool,\n/);
    expect(addToolsIndexEntry(once, 'a-rather-long-tool-slug-for-wrapping')).toBe(once);
  });

  it('quotes a web index key only when it is not an identifier', () => {
    const source = readFileSync(join(repoRoot, webIndex), 'utf8');
    expect(addWebIndexEntry(source, 'abc')).toContain("  abc: () => import('./abc/UI.svelte'),");
    expect(addWebIndexEntry(source, 'a-b')).toContain("  'a-b': () => import('./a-b/UI.svelte'),");
    const twice = addWebIndexEntry(addWebIndexEntry(source, 'abc'), 'abc');
    expect(twice.match(/abc/g)).toHaveLength(2);
  });

  it('adds a spec loader line sorted, idempotently, wrapped the way Prettier wraps it', () => {
    const source = readFileSync(join(repoRoot, specsIndex), 'utf8');
    const once = addSpecsIndexEntry(source, 'abc');
    expect(once).toContain("  abc: () => import('@tooly/tools/specs/abc').then((m) => m.abcSpec),");
    expect(once.indexOf("'@tooly/tools/specs/abc'")).toBeLessThan(once.indexOf("'@tooly/tools/specs/codec'"));
    expect(addSpecsIndexEntry(once, 'abc')).toBe(once);
  });

  it('adds a worker loader line the same way', () => {
    const source = readFileSync(join(repoRoot, browserModes), 'utf8');
    const once = addBrowserModesEntry(source, 'abc');
    expect(once).toContain("  abc: () => import('@tooly/tools/tools/abc').then((m) => m.abcTool),");
    expect(addBrowserModesEntry(once, 'abc')).toBe(once);
  });

  it('throws when a loader map anchor is missing', () => {
    expect(() => addSpecsIndexEntry('export const OTHER = {};\n', 'abc')).toThrow(/anchor/);
    expect(() => addBrowserModesEntry('const OTHER = {};\n', 'abc')).toThrow(/anchor/);
  });

  it('throws when the web index anchor is missing', () => {
    expect(() => addWebIndexEntry('export const OTHER = {};\n', 'abc')).toThrow(/anchor/);
  });
});

describe('pnpm new-tool (CLI)', () => {
  it('creates a form tool, prints the next steps and exits 0', () => {
    const result = cli('zz-generator-fixture', '--category', 'text', '--root', root);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('tool_zz_generator_fixture_field_');
    expect(result.stdout).not.toContain('tests/e2e/drivers.ts');
    expect(result.stdout).toContain('openapi:write');
    expect(statSync(join(root, 'packages/tools/src/tools/zz-generator-fixture/tool.ts')).isFile()).toBe(true);
    expect(existsSync(join(root, 'apps/web/src/tools/zz-generator-fixture/UI.svelte'))).toBe(false);
  });

  it('creates a custom UI with --ui custom and asks for an e2e driver', () => {
    const result = cli('zz-generator-fixture', '--category', 'text', '--ui', 'custom', '--root', root);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('tests/e2e/drivers.ts');
    expect(statSync(join(root, 'apps/web/src/tools/zz-generator-fixture/UI.svelte')).isFile()).toBe(true);
  });

  it('exits non-zero with "already exists" on stderr for a second run', () => {
    expect(cli('zz-generator-fixture', '--category', 'text', '--root', root).status).toBe(0);
    const second = cli('zz-generator-fixture', '--category', 'text', '--root', root);
    expect(second.status).not.toBe(0);
    expect(second.stderr).toContain('already exists');
  });

  it('rejects Bad_Slug on stderr', () => {
    const result = cli('Bad_Slug', '--category', 'text', '--root', root);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Bad_Slug');
  });

  it.each([
    [[]],
    [['zz-generator-fixture']],
    [['--category', 'text']],
    [['zz-generator-fixture', '--category']],
    [['zz-generator-fixture', '--category', 'text', '--bogus']],
    [['one', 'two', '--category', 'text']],
    [['zz-generator-fixture', '--category', 'text', '--ui', 'form']],
    [['zz-generator-fixture', '--category', 'text', '--ui']],
  ])('prints usage and exits non-zero for the arguments %j', (args) => {
    const result = cli(...args, '--root', root);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Usage:');
  });
});
