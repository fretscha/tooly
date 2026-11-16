import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { randomPortTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('random-port manifest', () => {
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

describe('random-port generate', () => {
  const [generate] = tool.modes;
  if (!generate) throw new Error('missing generate mode');

  it('returns a port inside the range', async () => {
    const { port } = (await generate.run({ min: 8000, max: 8003 }, createFixedDeps())) as { port: number };
    expect(port).toBeGreaterThanOrEqual(8000);
    expect(port).toBeLessThanOrEqual(8003);
  });

  it('defaults to 1024..65535 and rejects ports outside 1..65535', () => {
    expect(v.parse(generate.input, {})).toEqual({ min: 1024, max: 65_535 });
    expect(v.safeParse(generate.input, { min: 0, max: 10 }).success).toBe(false);
    expect(v.safeParse(generate.input, { min: 1, max: 65_536 }).success).toBe(false);
  });

  it('is reachable under its old slug', () => {
    expect(tool.aliases).toEqual([{ slug: 'random-port-generator', mode: 'generate' }]);
  });
});
