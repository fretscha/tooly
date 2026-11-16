import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import type { ModeDef } from '../../contract.ts';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { idTool } from './tool.ts';

function modeOf(id: string): ModeDef {
  const mode = idTool.modes.find((m) => m.id === id);
  if (!mode) {
    throw new Error(`id has no mode ${id}`);
  }
  return mode;
}

describe('id manifest', () => {
  it('passes registry validation', () => {
    expect(() => createRegistry([idTool])).not.toThrow();
  });

  it.each(idTool.modes.map((mode) => [mode.id, mode] as const))('%s example parses and runs', async (_id, mode) => {
    const parsed = v.parse(mode.input, mode.example);
    const result = await mode.run(parsed, createFixedDeps());
    expect(() => v.parse(mode.output, result)).not.toThrow();
  });

  it('does not treat generated ids as secrets', () => {
    expect(modeOf('generate').secret).toBeUndefined();
  });

  it('bounds count to 1..1000 and defaults it to 1', () => {
    const { input } = modeOf('generate');
    expect(v.safeParse(input, { kind: 'uuid-v4', count: 0 }).success).toBe(false);
    expect(v.safeParse(input, { kind: 'uuid-v4', count: 1001 }).success).toBe(false);
    expect(v.safeParse(input, { kind: 'uuid-v4', count: 1.5 }).success).toBe(false);
    expect(v.parse(input, { kind: 'uuid-v4' })).toMatchObject({ count: 1 });
  });

  it('rejects a namespace that is not a uuid', () => {
    expect(v.safeParse(modeOf('generate').input, { kind: 'uuid-v5', namespace: 'nope', name: 'x' }).success).toBe(
      false,
    );
  });

  it('resolves legacy aliases to generate with their kind', () => {
    const registry = createRegistry([idTool]);
    const expected = { 'uuid-generator': 'uuid-v4', 'ulid-generator': 'ulid' };
    for (const [slug, kind] of Object.entries(expected)) {
      const resolved = registry.resolveAlias(slug);
      expect(resolved?.mode.id).toBe('generate');
      expect(resolved?.params).toEqual({ kind });
    }
  });
});
