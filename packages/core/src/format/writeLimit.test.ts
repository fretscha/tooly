import { afterEach, describe, expect, it, vi } from 'vitest';
import { convertFormat } from './format.ts';
import * as json from './json.ts';
import { MAX_WRITTEN_LENGTH } from './limits.ts';
import * as yaml from './yaml.ts';

// Spies wrap the real writers, so a call that gets through still produces real output.
vi.mock('./json.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./json.ts')>();
  return { ...actual, stringifyJson: vi.fn(actual.stringifyJson) };
});
vi.mock('./yaml.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./yaml.ts')>();
  return { ...actual, stringifyYaml: vi.fn(actual.stringifyYaml) };
});

// 254 levels of arrays around ~140 kB of leaf items: under the YAML value limits (about 140,500 tokens), still
// hundreds of megabytes of indentation at indent 8.
const deepText = (items: number): string =>
  `${'['.repeat(254)}${Array.from({ length: items }, () => '1').join(',')}${']'.repeat(254)}`;

afterEach(() => {
  vi.mocked(json.stringifyJson).mockClear();
  vi.mocked(yaml.stringifyYaml).mockClear();
});

describe('the format write limit', () => {
  const amplification = deepText(70_000);

  it.each([
    ['json', 'yaml'],
    ['json', 'json'],
    ['yaml', 'yaml'],
    ['yaml', 'json'],
  ] as const)(
    'refuses %s to %s at indent 8 without calling the writer',
    (from, to) => {
      expect(amplification.length).toBeLessThan(1_000_000);
      expect(() => convertFormat({ from, to, text: amplification, indent: 8 })).toThrow(
        expect.objectContaining({ code: 'output-too-large' }),
      );
      expect(json.stringifyJson).not.toHaveBeenCalled();
      expect(yaml.stringifyYaml).not.toHaveBeenCalled();
    },
    30_000,
  );

  it('still converts the same document minified to JSON, where indentation costs nothing', () => {
    const out = convertFormat({ from: 'json', to: 'json', text: amplification, indent: 0 });
    expect(out.length).toBe(amplification.length);
  });

  // The API's default output cap is 8 MiB; a flat document just under it must not be refused by the estimate.
  // Sizes put each output between 8.0 and 8.4 MB. YAML input uses few long entries: the library's duplicate-key
  // check is quadratic in the number of keys, which has nothing to do with the write limit.
  it.each([
    ['json', 'yaml', 8, 100_000, 70],
    ['json', 'json', 8, 85_000, 70],
    ['yaml', 'json', 2, 9_000, 900],
  ] as const)(
    'converts a flat document whose %s to %s output is just under 8 MiB',
    (from, to, n, entries, size) => {
      const value = 'v'.repeat(size);
      const source =
        from === 'json'
          ? `{${Array.from({ length: entries }, (_, i) => `"key${String(i).padStart(6, '0')}":"${value}"`).join(',')}}`
          : Array.from({ length: entries }, (_, i) => `key${String(i).padStart(6, '0')}: ${value}`).join('\n');
      const out = convertFormat({ from, to, text: source, indent: n });
      expect(out.length).toBeGreaterThan(8_000_000);
      expect(new TextEncoder().encode(out).length).toBeLessThan(8_388_608);
      expect(out.length).toBeLessThan(MAX_WRITTEN_LENGTH);
    },
    30_000,
  );
});
