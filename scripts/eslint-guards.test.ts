import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it, vi } from 'vitest';

// Every test spawns type-aware eslint work, and the first one also pays for loading the project. Alone the slowest test
// takes about 2.2 s; in a full `pnpm test`, with 200 other files competing for the CPU, it took 5.2 to 7.1 s and
// tripped vitest's 5 s default. The timeout is ten times the slowest figure measured, so only a hang fails.
vi.setConfig({ testTimeout: 90_000 });

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const eslint = new ESLint({ cwd: repoRoot });
const RULE = '@typescript-eslint/no-restricted-imports';
// import() is not covered by the import rule; a selector catches it.
const DYNAMIC_RULE = 'no-restricted-syntax';
const ASTRO_RULE = 'no-restricted-imports';

/**
 * Lints fixture text as if it were the given file. The paths are real files so the type-aware parser finds their
 * project; the text replaces their content for this run only.
 */
async function restrictedImports(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: `${repoRoot}${filePath}` });
  const fatal = result?.messages.filter((message) => message.fatal) ?? [];
  expect(fatal, 'the fixture must parse').toEqual([]);
  return (result?.messages ?? [])
    .filter((message) => [RULE, DYNAMIC_RULE, ASTRO_RULE].includes(message.ruleId ?? ''))
    .map((message) => message.message);
}

const coreValue = "import { lookupDns } from '@tooly/core';\nexport const x = lookupDns;\n";
const coreType = "import type { DnsResolver } from '@tooly/core';\nexport type X = DnsResolver;\n";
const manifest = "import { codecTool } from '@tooly/tools/tools/codec';\nexport const x = codecTool;\n";
const spec = "import { codecSpec } from '@tooly/tools/specs/codec';\nexport const x = codecSpec;\n";
const registryValue = "import { registry } from '@tooly/tools';\nexport const x = registry;\n";
const registryType = "import type { ToolSpec } from '@tooly/tools';\nexport type X = ToolSpec;\n";

describe('web main-thread code loads specs, never implementations', () => {
  it.each([
    ['a core value', coreValue],
    ['a tool manifest', manifest],
    ['the registry', registryValue],
  ])('rejects %s in a lib module', async (_what, code) => {
    expect(await restrictedImports('apps/web/src/lib/runMode.ts', code)).toHaveLength(1);
  });

  it('rejects a tool manifest in a tool UI component', async () => {
    const svelte = `<script lang="ts">\n  import { codecTool } from '@tooly/tools/tools/codec';\n  void codecTool;\n</script>\n`;
    expect(await restrictedImports('apps/web/src/tools/codec/UI.svelte', svelte)).toHaveLength(1);
  });

  it.each([
    ['a core type', coreType],
    ['a spec', spec],
    ['a registry type', registryType],
  ])('allows %s', async (_what, code) => {
    expect(await restrictedImports('apps/web/src/tools/codec/codecs.ts', code)).toEqual([]);
  });

  it.each(['apps/web/src/lib/browserModes.ts', 'apps/web/src/lib/toolMeta.ts', 'apps/web/src/tools/specs.test.ts'])(
    'exempts the worker side, build-time files and tests (%s)',
    async (file) => {
      expect(await restrictedImports(file, manifest)).toEqual([]);
    },
  );
});

describe('a tool schema carries no runtime code of core', () => {
  it('rejects a value import from @tooly/core', async () => {
    expect(await restrictedImports('packages/tools/src/tools/jwt/schema.ts', coreValue)).toHaveLength(1);
  });

  it('allows a type import from @tooly/core', async () => {
    expect(await restrictedImports('packages/tools/src/tools/jwt/schema.ts', coreType)).toEqual([]);
  });

  it('does not restrict the implementation file', async () => {
    expect(await restrictedImports('packages/tools/src/tools/jwt/tool.ts', coreValue)).toEqual([]);
  });
});

describe('test support stays out of production files', () => {
  const importing = (source: string) => `import { x } from '${source}';\nexport const y = x;\n`;

  it.each([
    ['./testing', importing('./testing')],
    ['./testing.js', importing('./testing.js')],
    ['../testSupport.js', importing('../testSupport.js')],
    ['@tooly/tools/testing', importing('@tooly/tools/testing')],
    ['a dynamic import of @tooly/tools/testing', "export const y = import('@tooly/tools/testing');\n"],
    ['a dynamic import of ./testSupport.js', "export const y = import('./testSupport.js');\n"],
  ])('rejects %s in a server module', async (_what, code) => {
    // The package path also matches a pattern, so one import can be reported twice.
    expect(await restrictedImports('apps/server/src/app.ts', code)).not.toEqual([]);
  });

  it('rejects the same static import in an .astro file', async () => {
    const astro = `---\nimport { x } from '@tooly/tools/testing';\n---\n<p>{x}</p>\n`;
    expect(await restrictedImports('apps/web/src/layouts/Shell.astro', astro)).not.toEqual([]);
  });

  it('allows a test file to import them', async () => {
    expect(await restrictedImports('apps/server/src/test/helpers.ts', importing('@tooly/tools/testing'))).toEqual([]);
  });
});
