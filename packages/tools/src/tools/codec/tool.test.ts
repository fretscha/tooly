import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import type { ModeDef } from '../../contract.ts';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { codecTool } from './tool.ts';

function modeOf(id: string): ModeDef {
  const mode = codecTool.modes.find((m) => m.id === id);
  if (!mode) {
    throw new Error(`codec has no mode ${id}`);
  }
  return mode;
}

describe('codec manifest', () => {
  it('runs both modes in the worker pool because a 1 MB input can take hundreds of milliseconds', () => {
    expect(codecTool.modes.map((m) => m.heavy)).toEqual([true, true]);
  });

  it('passes registry validation', () => {
    expect(() => createRegistry([codecTool])).not.toThrow();
  });

  it.each(codecTool.modes.map((mode) => [mode.id, mode] as const))('%s example parses and runs', async (_id, mode) => {
    const parsed = v.parse(mode.input, mode.example);
    const result = await mode.run(parsed, createFixedDeps());
    expect(() => v.parse(mode.output, result)).not.toThrow();
  });

  it('decode example reverses the encode example', async () => {
    const encode = modeOf('encode');
    const encoded = (await encode.run(v.parse(encode.input, encode.example), createFixedDeps())) as { text: string };
    expect(encoded.text).toBe((modeOf('decode').example as { text: string }).text);
  });

  it('resolves every legacy alias to encode with its codec', () => {
    const registry = createRegistry([codecTool]);
    const expected = {
      'base64-string-converter': 'base64',
      'url-encoder': 'url',
      'html-entities': 'html-entities',
      'text-to-binary': 'binary',
      'text-to-unicode': 'unicode-escape',
      'text-to-nato-alphabet': 'nato',
    };
    for (const [slug, codec] of Object.entries(expected)) {
      const resolved = registry.resolveAlias(slug);
      expect(resolved?.mode.id).toBe('encode');
      expect(resolved?.params).toEqual({ codec });
    }
  });

  it('rejects text over 1,000,000 characters', () => {
    expect(v.safeParse(modeOf('encode').input, { codec: 'url', text: 'a'.repeat(1_000_001) }).success).toBe(false);
  });
});
