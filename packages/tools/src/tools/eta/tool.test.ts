import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { etaTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('eta manifest', () => {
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

describe('eta behaviour in the manifest', () => {
  const [mode] = tool.modes;

  it('starts from the injected clock when the start is empty', async () => {
    const now = new Date('2026-11-18T12:00:00.000Z');
    const input = v.parse(mode?.input ?? v.never(), { total: 60, amount: 1, unit: 'seconds' });
    const result = await mode?.run(input, createFixedDeps({ now }));
    expect(result).toEqual({ durationMs: 60_000, duration: '1m', end: '2026-11-18T12:01:00.000Z' });
  });

  it.each([0, -1, 1e12 + 1, Number.NaN])('rejects a total of %s', (total) => {
    expect(v.safeParse(mode?.input ?? v.never(), { total, amount: 1 }).success).toBe(false);
  });

  it('rejects a span above 1e6 and a start above 64 characters', () => {
    expect(v.safeParse(mode?.input ?? v.never(), { total: 1, amount: 1, span: 1e6 + 1 }).success).toBe(false);
    expect(v.safeParse(mode?.input ?? v.never(), { total: 1, amount: 1, start: 'x'.repeat(65) }).success).toBe(false);
  });
});
