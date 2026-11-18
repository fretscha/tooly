import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { unitsTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('units manifest', () => {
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

describe('units modes', () => {
  const mode = (id: string) => {
    const found = tool.modes.find((candidate) => candidate.id === id);
    if (found === undefined) throw new Error(`no mode ${id}`);
    return found;
  };

  it('temperature defaults to Celsius and rejects a value out of bounds', () => {
    expect(v.parse(mode('temperature').input, { value: 20 })).toEqual({ value: 20, from: 'celsius' });
    expect(v.safeParse(mode('temperature').input, { value: 1e12 + 1 }).success).toBe(false);
    expect(v.safeParse(mode('temperature').input, { value: Number.NaN }).success).toBe(false);
    expect(v.safeParse(mode('temperature').input, { value: 1, from: 'rømer' }).success).toBe(false);
  });

  it('percentage defaults to "of" and rejects a value out of bounds', () => {
    expect(v.parse(mode('percentage').input, { a: 1, b: 2 })).toEqual({ operation: 'of', a: 1, b: 2 });
    expect(v.safeParse(mode('percentage').input, { a: 1e15 + 1, b: 2 }).success).toBe(false);
  });

  it('the aliases keep their mode', () => {
    expect(tool.aliases).toEqual([
      { slug: 'temperature-converter', mode: 'temperature' },
      { slug: 'percentage-calculator', mode: 'percentage' },
    ]);
  });

  it('runs both modes', async () => {
    const deps = createFixedDeps();
    expect(await mode('percentage').run({ operation: 'change', a: 200, b: 150 }, deps)).toEqual({ result: -25 });
    expect(await mode('temperature').run({ value: 100, from: 'celsius' }, deps)).toMatchObject({ fahrenheit: 212 });
  });
});
