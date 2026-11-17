import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { linesTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('lines manifest', () => {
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

describe('lines convert mode', () => {
  const found = tool.modes[0];
  if (found === undefined) throw new Error('the lines tool has no modes');
  const mode = found;

  it('runs its example to the documented list', async () => {
    const result = await mode.run(v.parse(mode.input, mode.example), createFixedDeps());
    expect(result).toEqual({ text: '["apple", "banana", "cherry"]' });
  });

  it('defaults to a comma and a space between items, kept untrimmed', () => {
    const parsed = v.parse(mode.input, { text: 'a' }) as { separator: string; trim: boolean; removeEmpty: boolean };
    expect(parsed).toMatchObject({ separator: ', ', trim: true, removeEmpty: true });
  });

  it('refuses a text or an affix above its bound', () => {
    expect(v.safeParse(mode.input, { text: 'x'.repeat(1_000_001) }).success).toBe(false);
    expect(v.safeParse(mode.input, { text: 'a', separator: 'x'.repeat(51) }).success).toBe(false);
  });
});
