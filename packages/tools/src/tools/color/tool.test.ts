import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { colorTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('color manifest', () => {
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

describe('color modes', () => {
  const convert = tool.modes[0];
  if (convert === undefined) throw new Error('no mode');

  it('puts only the colour in the page URL, and bounds it to 1..100 characters', () => {
    expect(convert.urlFields).toEqual(['color']);
    expect(convert.persistFields ?? []).toEqual([]);
    const accepts = (color: string) => v.safeParse(convert.input, { color }).success;
    expect([accepts(''), accepts('x'), accepts('x'.repeat(100)), accepts('x'.repeat(101))]).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });

  it('keeps its old slug as an alias', () => {
    expect(tool.aliases).toEqual([{ slug: 'color-converter', mode: 'convert' }]);
  });

  it('refuses a blank colour with its own code', () => {
    expect(() => convert.run({ color: '   ' }, createFixedDeps())).toThrow(
      expect.objectContaining({ code: 'invalid-color', field: 'color' }),
    );
  });
});
