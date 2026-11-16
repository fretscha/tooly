import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { SQL_DIALECTS } from '@tooly/core';
import { SQL_DIALECT_IDS } from './schema.ts';
import { sqlFormatTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('sql-format manifest', () => {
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

describe('sql-format dialects', () => {
  it('offers exactly the dialects of core', () => {
    expect([...SQL_DIALECT_IDS]).toEqual([...SQL_DIALECTS]);
  });

  it('formats the example and fills the defaults', async () => {
    const mode = tool.modes[0];
    if (!mode) throw new Error('no mode');
    const parsed = v.parse(mode.input, { text: 'select a from t' });
    expect(parsed).toEqual({ text: 'select a from t', dialect: 'sql', keywordCase: 'upper', indent: 2 });
    expect(await mode.run(parsed, createFixedDeps())).toEqual({ text: 'SELECT\n  a\nFROM\n  t' });
  });

  it('keeps the old slug as an alias of the format mode', () => {
    expect(tool.aliases).toContainEqual({ slug: 'sql-prettify', mode: 'format' });
  });

  it('bounds the input', () => {
    const mode = tool.modes[0];
    if (!mode) throw new Error('no mode');
    expect(v.safeParse(mode.input, { text: 'x'.repeat(100_001) }).success).toBe(false);
    expect(v.safeParse(mode.input, { text: 'x', indent: 9 }).success).toBe(false);
    expect(v.safeParse(mode.input, { text: 'x', indent: 0 }).success).toBe(false);
  });
});
