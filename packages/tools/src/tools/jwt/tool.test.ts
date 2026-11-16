import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { jwtTool } from './tool.ts';

function modeOf(id: string) {
  const mode = jwtTool.modes.find((m) => m.id === id);
  if (!mode) {
    throw new Error(`jwt has no mode ${id}`);
  }
  return mode;
}

describe('jwt manifest', () => {
  it('passes registry validation', () => {
    expect(() => createRegistry([jwtTool])).not.toThrow();
  });

  it.each(jwtTool.modes.map((mode) => [mode.id, mode] as const))('%s example parses and runs', async (_id, mode) => {
    const parsed = v.parse(mode.input, mode.example);
    const result = await mode.run(parsed, createFixedDeps());
    expect(() => v.parse(mode.output, result)).not.toThrow();
  });

  it('verify example actually verifies and is not expired', async () => {
    const mode = modeOf('verify');
    const result = await mode.run(v.parse(mode.input, mode.example), createFixedDeps());
    expect(result).toMatchObject({ signatureValid: true, expired: false, notYetValid: false });
  });

  it('sign example output verifies with the same key', async () => {
    const signMode = modeOf('sign');
    const { token } = (await signMode.run(v.parse(signMode.input, signMode.example), createFixedDeps())) as {
      token: string;
    };
    const verify = modeOf('verify');
    const key = (verify.example as { key: string }).key;
    expect(await verify.run({ token, key }, createFixedDeps())).toMatchObject({ signatureValid: true });
  });

  it('never puts tokens or keys in the URL or local storage', () => {
    for (const mode of jwtTool.modes) {
      expect(mode.urlFields, mode.id).toBeUndefined();
      expect(mode.persistFields, mode.id).toBeUndefined();
      expect(mode.runsOn, mode.id).toBe('browser');
      expect(mode.secret, mode.id).toBe(true);
    }
  });

  it('caps token and key length at 16,384 characters', () => {
    const long = 'a'.repeat(16_385);
    expect(v.safeParse(modeOf('decode').input, { token: long }).success).toBe(false);
    expect(v.safeParse(modeOf('verify').input, { token: 'a.b.c', key: long }).success).toBe(false);
    expect(v.safeParse(modeOf('sign').input, { payload: {}, key: long, alg: 'HS256' }).success).toBe(false);
  });

  it('resolves the jwt-parser alias to decode', () => {
    expect(createRegistry([jwtTool]).resolveAlias('jwt-parser')?.mode.id).toBe('decode');
  });
});
