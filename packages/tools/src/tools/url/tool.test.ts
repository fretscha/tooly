import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { urlTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('url manifest', () => {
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

describe('url modes', () => {
  const parse = tool.modes[0];
  if (parse === undefined) throw new Error('no mode');

  it('keeps the URL out of the page URL and storage, and bounds it', () => {
    expect(parse.urlFields ?? []).toEqual([]);
    expect(parse.persistFields ?? []).toEqual([]);
    const accepts = (url: string) => v.safeParse(parse.input, { url }).success;
    expect([accepts('x'.repeat(2_000)), accepts('x'.repeat(2_001)), accepts('')]).toEqual([true, false, false]);
  });

  it('keeps its old slug as an alias', () => {
    expect(tool.aliases).toEqual([{ slug: 'url-parser', mode: 'parse' }]);
  });

  it('reports an empty parameter list for a URL without a query', async () => {
    const result = await parse.run({ url: 'https://example.org/' }, createFixedDeps());
    expect(result).toMatchObject({ params: [] });
  });
});
