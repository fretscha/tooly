import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { textStatsTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('text-stats manifest', () => {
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

describe('text-stats count mode', () => {
  const found = tool.modes[0];
  if (found === undefined) throw new Error('the text-stats tool has no modes');
  const mode = found;

  it('runs its example to the documented counts', async () => {
    const result = await mode.run(v.parse(mode.input, mode.example), createFixedDeps());
    expect(result).toEqual({
      characters: 26,
      charactersNoSpaces: 23,
      words: 4,
      lines: 2,
      codePoints: 26,
      bytes: 27,
    });
  });

  it('refuses a text above its bound', () => {
    expect(v.safeParse(mode.input, { text: 'x'.repeat(1_000_001) }).success).toBe(false);
  });
});
