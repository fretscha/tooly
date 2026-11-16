import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { BCRYPT_MAX_COST, BCRYPT_MIN_COST } from '@tooly/core';
import { COST_MAX, COST_MIN } from './schema.ts';
import { passwordHashTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('password-hash manifest', () => {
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

  it('keeps the schema bounds in step with core', () => {
    expect([COST_MIN, COST_MAX]).toEqual([BCRYPT_MIN_COST, BCRYPT_MAX_COST]);
  });

  it('is secret in both modes, with no URL or stored fields', () => {
    for (const mode of tool.modes) {
      expect(mode.secret).toBe(true);
      expect(mode.urlFields ?? []).toEqual([]);
      expect(mode.persistFields ?? []).toEqual([]);
    }
  });
});
