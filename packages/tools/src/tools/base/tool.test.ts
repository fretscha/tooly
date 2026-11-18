import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { baseTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('base manifest', () => {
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

describe('base convert mode', () => {
  const [mode] = tool.modes;
  if (mode === undefined) throw new Error('no mode');

  it('defaults to base 10 to base 36 in lower case', () => {
    expect(v.parse(mode.input, { value: '255' })).toEqual({ value: '255', from: 10, to: 36, uppercase: false });
  });

  it('bounds the value and the bases', () => {
    const bad = (extra: object) => v.safeParse(mode.input, { value: '1', ...extra }).success;
    expect(bad({})).toBe(true);
    expect(bad({ value: '' })).toBe(false);
    expect(bad({ value: '1'.repeat(1_001) })).toBe(false);
    expect(bad({ from: 1 })).toBe(false);
    expect(bad({ from: 65 })).toBe(false);
    expect(bad({ to: 2.5 })).toBe(false);
    expect(bad({ to: 64 })).toBe(true);
  });

  it('keeps its old slug as an alias', () => {
    expect(tool.aliases).toEqual([{ slug: 'base-converter', mode: 'convert' }]);
  });

  it('runs', async () => {
    expect(await mode.run({ value: 'ff', from: 16, to: 2, uppercase: true }, createFixedDeps())).toMatchObject({
      decimal: '255',
      hex: 'FF',
      custom: '11111111',
    });
  });
});
