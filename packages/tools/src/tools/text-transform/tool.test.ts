import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { textTransformTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('text-transform manifest', () => {
  it('passes registry validation', () => {
    expect(() => createRegistry([tool])).not.toThrow();
  });

  it.each(cases)('%s example parses and runs', async (_id, mode) => {
    const parsed = v.parse(mode.input, mode.example);
    const result = await mode.run(parsed, createFixedDeps());
    expect(() => v.parse(mode.output, result)).not.toThrow();
  });

  it.each(cases)('%s rejects input that is not an object', (_id, mode) => {
    expect(v.safeParse(mode.input, 'not an object').success).toBe(false);
  });
});

describe('text-transform modes', () => {
  const find = (id: string) => {
    const mode = tool.modes.find((m) => m.id === id);
    if (!mode) throw new Error(`missing mode ${id}`);
    return mode;
  };
  const run = (id: string, input: unknown) => {
    const mode = find(id);
    return mode.run(v.parse(mode.input, input), createFixedDeps());
  };

  it('case answers with one field per style', async () => {
    const result = (await run('case', { text: 'fooBar baz-qux' })) as Record<string, string>;
    expect(Object.keys(result)).toEqual([
      'lower',
      'upper',
      'camel',
      'pascal',
      'capital',
      'sentence',
      'constant',
      'snake',
      'kebab',
      'dot',
      'path',
      'train',
    ]);
    expect(result['kebab']).toBe('foo-bar-baz-qux');
  });

  it('runs case conversion, and only case conversion, in the pool', () => {
    expect(tool.modes.filter((mode) => mode.heavy === true).map((mode) => mode.id)).toEqual(['case']);
  });

  it('slug fills the defaults', async () => {
    expect(await run('slug', { text: 'Hello World' })).toEqual({ text: 'hello-world' });
  });

  it('numeronym shortens long words', async () => {
    expect(await run('numeronym', { text: 'internationalization' })).toEqual({ text: 'i18n' });
  });

  it('obfuscate fills the defaults', async () => {
    expect(await run('obfuscate', { text: 'Lorem ipsum dolor' })).toEqual({ text: 'Lore* ***** *olor' });
  });

  it('obfuscate is a secret mode that never writes its text to the URL or storage', () => {
    const mode = find('obfuscate');
    expect(mode.secret).toBe(true);
    expect(mode.urlFields).toBeUndefined();
    expect(mode.persistFields).toBeUndefined();
  });

  it('lengths are bounded', () => {
    const over = (id: string, input: unknown) => v.safeParse(find(id).input, input).success;
    expect(over('case', { text: 'a'.repeat(100_001) })).toBe(false);
    expect(over('case', { text: 'a'.repeat(100_000) })).toBe(true);
    for (const id of ['slug', 'numeronym', 'obfuscate']) {
      expect(over(id, { text: 'a'.repeat(10_001) }), id).toBe(false);
      expect(over(id, { text: 'a'.repeat(10_000) }), id).toBe(true);
    }
    expect(over('obfuscate', { text: 'a', keepFirst: 101 })).toBe(false);
    expect(over('obfuscate', { text: 'a', keepLast: -1 })).toBe(false);
    expect(over('obfuscate', { text: 'a', keepFirst: 1.5 })).toBe(false);
    expect(over('slug', { text: 'a', separator: 'dot' })).toBe(false);
  });

  it('the old slugs are aliases of the matching mode', () => {
    const registry = createRegistry([tool]);
    expect(registry.resolveAlias('case-converter')?.mode.id).toBe('case');
    expect(registry.resolveAlias('slugify-string')?.mode.id).toBe('slug');
    expect(registry.resolveAlias('numeronym-generator')?.mode.id).toBe('numeronym');
    expect(registry.resolveAlias('string-obfuscator')?.mode.id).toBe('obfuscate');
  });
});
