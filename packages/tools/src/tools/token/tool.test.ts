import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { tokenTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('token manifest', () => {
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

  it('is secret and keeps its settings out of the URL and storage', () => {
    const [mode] = tool.modes;
    expect(mode?.secret).toBe(true);
    expect(mode?.urlFields).toBeUndefined();
    expect(mode?.persistFields).toBeUndefined();
  });

  it('bounds the length to 1..512 and defaults to 64 letters and digits', () => {
    const input = tool.modes[0]?.input;
    if (!input) throw new Error('token has no mode');
    for (const length of [0, 513, 1.5]) expect(v.safeParse(input, { length }).success).toBe(false);
    expect(v.parse(input, {})).toEqual({
      length: 64,
      uppercase: true,
      lowercase: true,
      numbers: true,
      symbols: false,
    });
  });
});
