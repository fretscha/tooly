import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { basicAuthTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('basic-auth manifest', () => {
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

describe('basic-auth modes', () => {
  const generate = tool.modes[0];
  if (generate === undefined) throw new Error('no mode');

  it('is secret, masks the password and stores nothing', () => {
    expect(generate.secret).toBe(true);
    expect(generate.ui?.fields?.['password']).toEqual({ widget: 'secret' });
    expect(generate.urlFields ?? []).toEqual([]);
    expect(generate.persistFields ?? []).toEqual([]);
  });

  it('bounds both fields at 255 and defaults them to empty', () => {
    const accepts = (input: object) => v.safeParse(generate.input, input).success;
    expect([
      accepts({ username: 'x'.repeat(255), password: 'x'.repeat(255) }),
      accepts({ username: 'x'.repeat(256) }),
      accepts({ password: 'x'.repeat(256) }),
      accepts({}),
    ]).toEqual([true, false, false, true]);
  });

  it('keeps its old slug as an alias', () => {
    expect(tool.aliases).toEqual([{ slug: 'basic-auth-generator', mode: 'generate' }]);
  });
});
