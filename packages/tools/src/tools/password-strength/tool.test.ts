import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { STRENGTH_MAX_LENGTH } from '@tooly/core';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { PASSWORD_MAX_LENGTH } from './schema.ts';
import { passwordStrengthTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('password-strength manifest', () => {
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

describe('password-strength analyse mode', () => {
  const mode = tool.modes[0];
  if (!mode) throw new Error('password-strength has no mode');

  it('is secret, keeps the password out of the URL and storage, and still runs live', () => {
    expect(mode.secret).toBe(true);
    expect(mode.urlFields).toBeUndefined();
    expect(mode.persistFields).toBeUndefined();
    expect(mode.ui).toEqual({ run: 'live', fields: { password: { widget: 'secret' } } });
  });

  it('is heavy, so a slow analysis runs in the server worker pool and not in its event loop', () => {
    expect(mode.heavy).toBe(true);
  });

  it('limits the password to the length the library checks', () => {
    expect(PASSWORD_MAX_LENGTH).toBe(STRENGTH_MAX_LENGTH);
    expect(v.safeParse(mode.input, { password: 'a'.repeat(PASSWORD_MAX_LENGTH) }).success).toBe(true);
    expect(v.safeParse(mode.input, { password: 'a'.repeat(PASSWORD_MAX_LENGTH + 1) }).success).toBe(false);
  });

  it('answers to the old slug', () => {
    expect(tool.aliases).toContainEqual({ slug: 'password-strength-analyser', mode: 'analyse' });
  });
});
