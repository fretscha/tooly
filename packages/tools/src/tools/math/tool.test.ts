import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { mathTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('math manifest', () => {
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

  const [evaluate] = tool.modes as [(typeof tool.modes)[number]];

  it('evaluates the example to its result', async () => {
    const parsed = v.parse(evaluate.input, evaluate.example);
    expect(await evaluate.run(parsed, createFixedDeps())).toEqual({ result: '14' });
  });

  it.each([
    ['an empty expression', ''],
    ['an expression above 1,000 characters', '1'.repeat(1_001)],
  ])('refuses %s in the schema', (_name, expression) => {
    expect(v.safeParse(evaluate.input, { expression }).success).toBe(false);
  });

  it('accepts an expression of 1,000 characters', () => {
    expect(v.safeParse(evaluate.input, { expression: '1'.repeat(1_000) }).success).toBe(true);
  });

  it('runs in the worker pool on the server, shares the expression in the URL and runs as the user types', () => {
    expect(evaluate).toMatchObject({ heavy: true, urlFields: ['expression'], ui: { run: 'live' } });
    expect(tool.aliases).toEqual([{ slug: 'math-evaluator', mode: 'evaluate' }]);
  });
});
