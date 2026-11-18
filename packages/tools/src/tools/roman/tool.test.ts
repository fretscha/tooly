import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { romanTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('roman manifest', () => {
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

describe('roman modes', () => {
  const mode = (id: string) => {
    const found = tool.modes.find((candidate) => candidate.id === id);
    if (found === undefined) throw new Error(`no mode ${id}`);
    return found;
  };

  it('bounds the number and the numeral', () => {
    const toRoman = (value: unknown) => v.safeParse(mode('to-roman').input, { value }).success;
    expect([toRoman(1), toRoman(3_999), toRoman(0), toRoman(4_000), toRoman(1.5)]).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
    const fromRoman = (roman: string) => v.safeParse(mode('from-roman').input, { roman }).success;
    expect([fromRoman('MMMDCCCLXXXVIII'), fromRoman(''), fromRoman('M'.repeat(16))]).toEqual([true, false, false]);
  });

  it('keeps its old slug as an alias of to-roman', () => {
    expect(tool.aliases).toEqual([{ slug: 'roman-numeral-converter', mode: 'to-roman' }]);
  });

  it('runs both modes', async () => {
    const deps = createFixedDeps();
    expect(await mode('to-roman').run({ value: 2026 }, deps)).toEqual({ roman: 'MMXXVI' });
    expect(await mode('from-roman').run({ roman: 'mmxxvi' }, deps)).toEqual({ value: 2026 });
  });
});
