import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { userAgentTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('user-agent manifest', () => {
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

describe('user-agent modes', () => {
  const parse = tool.modes[0];
  if (parse === undefined) throw new Error('no mode');

  it('puts only the user agent in the page URL, and bounds it', () => {
    expect(parse.urlFields).toEqual(['userAgent']);
    expect(parse.persistFields ?? []).toEqual([]);
    const accepts = (userAgent: string) => v.safeParse(parse.input, { userAgent }).success;
    expect([accepts('x'.repeat(1_000)), accepts('x'.repeat(1_001))]).toEqual([true, false]);
  });

  it('keeps its old slug as an alias', () => {
    expect(tool.aliases).toEqual([{ slug: 'user-agent-parser', mode: 'parse' }]);
  });

  it('refuses a blank user agent', () => {
    expect(() => parse.run({ userAgent: '  \t ' }, createFixedDeps())).toThrow(
      expect.objectContaining({ code: 'invalid-user-agent', field: 'userAgent' }),
    );
  });
});
