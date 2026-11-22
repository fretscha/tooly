import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { markdownTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('markdown manifest', () => {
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

  it('accepts 20,000 characters and refuses one more, and runs in the worker pool', () => {
    const mode = tool.modes[0];
    expect(mode).toBeDefined();
    if (!mode) return;
    expect(mode.heavy).toBe(true);
    expect(v.safeParse(mode.input, { markdown: 'a'.repeat(20_000) }).success).toBe(true);
    expect(v.safeParse(mode.input, { markdown: 'a'.repeat(20_001) }).success).toBe(false);
  });
});
