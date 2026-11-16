import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { coerceInput, type ModeDef } from '../../contract.ts';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { fileBase64Tool } from './tool.ts';

function modeOf(id: string): ModeDef {
  const mode = fileBase64Tool.modes.find((m) => m.id === id);
  if (!mode) {
    throw new Error(`file-base64 has no mode ${id}`);
  }
  return mode;
}

describe('file-base64 manifest', () => {
  it('runs decode in the worker pool (about 70 ms for 1.4 M characters) but encode inline (about 13 ms)', () => {
    expect(modeOf('decode').heavy).toBe(true);
    expect(modeOf('encode').heavy).toBeFalsy();
  });

  it('passes registry validation', () => {
    expect(() => createRegistry([fileBase64Tool])).not.toThrow();
  });

  it.each(fileBase64Tool.modes.map((mode) => [mode.id, mode] as const))(
    '%s example parses and runs',
    async (_id, mode) => {
      const parsed = v.parse(mode.input, mode.example);
      const result = await mode.run(parsed, createFixedDeps());
      expect(() => v.parse(mode.output, result)).not.toThrow();
    },
  );

  it('decode example reverses the encode example, comparing bytes as bytes', async () => {
    const encode = modeOf('encode');
    const decode = modeOf('decode');
    const encoded = (await encode.run(v.parse(encode.input, encode.example), createFixedDeps())) as { text: string };
    expect(encoded.text).toBe((decode.example as { text: string }).text);
    const decoded = (await decode.run(v.parse(decode.input, decode.example), createFixedDeps())) as {
      data: Uint8Array;
      mime: string;
    };
    expect(decoded.data).toEqual((encode.example as { data: Uint8Array }).data);
    expect(decoded.mime).toBe('image/png');
  });

  it('declares binary fields on both modes', () => {
    expect(modeOf('encode').binary).toEqual({ input: 'data' });
    expect(modeOf('decode').binary).toEqual({ output: { field: 'data', mimeField: 'mime' } });
    expect(modeOf('encode').runsOn).toBe('browser');
    expect(modeOf('decode').runsOn).toBe('browser');
  });

  it('persists only dataUri, on encode', () => {
    expect(modeOf('encode').persistFields).toEqual(['dataUri']);
    expect(modeOf('decode').persistFields).toBeUndefined();
    expect(modeOf('encode').secret).toBeFalsy();
  });

  it('defaults dataUri to false', () => {
    const parsed = v.parse(modeOf('encode').input, { data: new Uint8Array(1) }) as { dataUri: boolean };
    expect(parsed.dataUri).toBe(false);
  });

  it('coerces a query-string dataUri next to a binary body', () => {
    expect(coerceInput(modeOf('encode'), { dataUri: 'true' })).toEqual({ dataUri: true });
  });

  it('resolves the legacy alias to encode', () => {
    expect(createRegistry([fileBase64Tool]).resolveAlias('base64-file-converter')?.mode.id).toBe('encode');
  });

  it('enforces size caps', () => {
    const encode = modeOf('encode');
    expect(v.safeParse(encode.input, { data: new Uint8Array(1_048_576) }).success).toBe(true);
    expect(v.safeParse(encode.input, { data: new Uint8Array(1_048_577) }).success).toBe(false);
    expect(v.safeParse(encode.input, { data: new Uint8Array(1), mime: 'a'.repeat(256) }).success).toBe(false);
    expect(v.safeParse(modeOf('decode').input, { text: 'a'.repeat(1_500_001) }).success).toBe(false);
  });
});
