import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { safelinkTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('safelink manifest', () => {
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

describe('safelink modes', () => {
  const decode = tool.modes[0];
  if (decode === undefined) throw new Error('no mode');

  it('keeps the link out of the page URL and storage, and bounds it', () => {
    expect(decode.urlFields ?? []).toEqual([]);
    expect(decode.persistFields ?? []).toEqual([]);
    const accepts = (url: string) => v.safeParse(decode.input, { url }).success;
    expect([accepts('x'.repeat(8_000)), accepts('x'.repeat(8_001)), accepts('')]).toEqual([true, false, false]);
  });

  it('keeps its old slug as an alias', () => {
    expect(tool.aliases).toEqual([{ slug: 'safelink-decoder', mode: 'decode' }]);
  });

  it('decodes the example to the wrapped link', async () => {
    const result = await decode.run(v.parse(decode.input, decode.example), createFixedDeps());
    expect(result).toEqual({ url: 'https://example.org/path?a=1' });
  });
});
