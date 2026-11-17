import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { REGEX_CHEAT_SHEET, REGEX_FLAGS } from '@tooly/core';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { REGEX_FLAG_IDS } from './schema.ts';
import { regexTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);
const mode = (id: string) => {
  const found = tool.modes.find((candidate) => candidate.id === id);
  if (found === undefined) throw new Error(`the regex tool has no mode ${id}`);
  return found;
};

describe('regex manifest', () => {
  it('passes registry validation', () => {
    expect(() => createRegistry([tool])).not.toThrow();
  });

  it.each(cases)('%s example parses and runs', async (_id, m) => {
    const parsed = v.parse(m.input, m.example);
    const result = await m.run(parsed, createFixedDeps());
    expect(() => v.parse(m.output, result)).not.toThrow();
  });

  it.each(cases)('%s rejects input that is not an object', (_id, m) => {
    expect(v.safeParse(m.input, 'not an object').success).toBe(false);
  });

  it('keeps the schema copy of the flags equal to core', () => {
    expect([...REGEX_FLAG_IDS]).toEqual([...REGEX_FLAGS]);
  });

  it('takes over both legacy slugs', () => {
    expect(tool.aliases).toEqual([
      { slug: 'regex-tester', mode: 'test' },
      { slug: 'regex-memo', mode: 'cheat-sheet' },
    ]);
  });
});

describe('regex test mode', () => {
  const test = mode('test');

  it('finds the matches of its example', async () => {
    const out = (await test.run(v.parse(test.input, test.example), createFixedDeps())) as { count: number };
    expect(out.count).toBe(2);
  });

  it('defaults to no flags and bounds its strings', () => {
    expect(v.parse(test.input, { pattern: 'a', text: 'a' })).toEqual({ pattern: 'a', flags: [], text: 'a' });
    expect(v.safeParse(test.input, { pattern: 'a'.repeat(1_001), text: '' }).success).toBe(false);
    expect(v.safeParse(test.input, { pattern: 'a', text: 'x'.repeat(100_001) }).success).toBe(false);
  });

  it('bounds the flag list at the six flags it offers', () => {
    const six = ['i', 'm', 's', 'u', 'y', 'i'];
    expect(v.safeParse(test.input, { pattern: 'a', flags: six, text: '' }).success).toBe(true);
    expect(v.safeParse(test.input, { pattern: 'a', flags: [...six, 'm'], text: '' }).success).toBe(false);
  });

  it('does not offer the g flag, nor an unknown one', () => {
    for (const flag of ['g', 'd', 'x']) {
      expect(v.safeParse(test.input, { pattern: 'a', flags: [flag], text: '' }).success).toBe(false);
    }
  });
});

describe('regex cheat-sheet mode', () => {
  const sheet = mode('cheat-sheet');

  it('returns the whole cheat sheet for an empty input', async () => {
    const out = await sheet.run(v.parse(sheet.input, {}), createFixedDeps());
    expect(out).toEqual({ entries: [...REGEX_CHEAT_SHEET] });
  });
});
