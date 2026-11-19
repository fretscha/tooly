import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { emailNormalizeTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('email-normalize manifest', () => {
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

describe('email-normalize normalize mode', () => {
  const [normalize] = tool.modes as [(typeof tool.modes)[number]];

  it('normalises the example', async () => {
    const parsed = v.parse(normalize.input, normalize.example);
    expect(await normalize.run(parsed, createFixedDeps())).toEqual({
      text: 'johndoe@gmail.com\na.b+c@example.org',
      total: 2,
      invalid: 0,
    });
  });

  it('accepts 100,000 characters and refuses one more', () => {
    expect(v.safeParse(normalize.input, { emails: 'a'.repeat(100_000) }).success).toBe(true);
    expect(v.safeParse(normalize.input, { emails: 'a'.repeat(100_001) }).success).toBe(false);
  });

  it('runs in the worker pool on the server, because 50,000 refused lines come close to the inline limit', () => {
    expect(normalize.heavy).toBe(true);
  });

  it('keeps addresses out of the URL and out of browser storage, and edits them in a text area', () => {
    expect(normalize.urlFields ?? []).toEqual([]);
    expect(normalize.persistFields ?? []).toEqual([]);
    expect(normalize.ui).toEqual({ fields: { emails: { widget: 'textarea' } } });
    expect(tool.aliases).toEqual([{ slug: 'email-normalizer', mode: 'normalize' }]);
  });
});
