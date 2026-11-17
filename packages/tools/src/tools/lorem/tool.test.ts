import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { loremTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('lorem manifest', () => {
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

describe('lorem generate mode', () => {
  const mode = tool.modes.find((m) => m.id === 'generate');
  if (!mode) throw new Error('the lorem tool has no generate mode');

  it('uses the documented defaults and bounds', () => {
    const input = mode.input;
    expect(v.parse(input, {})).toEqual({
      paragraphs: 3,
      sentences: 5,
      words: 10,
      startWithLorem: true,
      asHtml: false,
    });
    expect(v.safeParse(input, { paragraphs: 100, sentences: 50, words: 50 }).success).toBe(true);
    for (const bad of [
      { paragraphs: 0 },
      { paragraphs: 101 },
      { sentences: 51 },
      { words: 0 },
      { words: 51 },
      { words: 2.5 },
    ])
      expect(v.safeParse(input, bad).success).toBe(false);
  });

  it('runs on submit and remembers every field', () => {
    expect(mode.ui?.run).toBe('submit');
    expect(mode.persistFields).toEqual(['paragraphs', 'sentences', 'words', 'startWithLorem', 'asHtml']);
  });

  it('draws its randomness from the deps it is handed', async () => {
    const input = { paragraphs: 1, sentences: 2, words: 6, startWithLorem: false, asHtml: false };
    const a = await mode.run(input, createFixedDeps());
    const b = await mode.run(input, createFixedDeps());
    expect(a).toEqual(b);
    // Same seed, same text above; a constant text would pass that too, so other seeds must give other texts.
    const others = await Promise.all([2, 3, 4].map((seed) => mode.run(input, createFixedDeps({ seed }))));
    expect(new Set([a, ...others].map((result) => JSON.stringify(result))).size).toBe(4);
  });
});
