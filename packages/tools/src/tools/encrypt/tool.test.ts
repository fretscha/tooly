import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { MAX_CIPHERTEXT, MAX_TEXT } from './schema.ts';
import { encryptTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);
const mode = (id: string) => {
  const found = tool.modes.find((m) => m.id === id);
  if (!found) throw new Error(`no mode ${id}`);
  return found;
};

describe('encrypt manifest', () => {
  it('passes registry validation', () => {
    expect(() => createRegistry([tool])).not.toThrow();
  });

  it.each(cases)('%s example parses and runs', { timeout: 30_000 }, async (_id, m) => {
    const parsed = v.parse(m.input, m.example);
    const result = await m.run(parsed, createFixedDeps());
    expect(() => v.parse(m.output, result)).not.toThrow();
  });

  it.each(cases)('%s rejects input that is not an object', (_id, m) => {
    expect(v.safeParse(m.input, 'not an object').success).toBe(false);
  });

  it('decrypts the encrypt example, and its own example ciphertext, with the example passphrase', async () => {
    const example = v.parse(mode('encrypt').input, mode('encrypt').example) as { text: string; passphrase: string };
    const { ciphertext } = (await mode('encrypt').run(example, createFixedDeps())) as { ciphertext: string };
    expect(await mode('decrypt').run({ ciphertext, passphrase: example.passphrase }, createFixedDeps())).toEqual({
      text: example.text,
      format: 'tooly-v1',
    });
    const sample = v.parse(mode('decrypt').input, mode('decrypt').example);
    expect(await mode('decrypt').run(sample, createFixedDeps())).toEqual({ text: example.text, format: 'tooly-v1' });
  });

  it('accepts a decrypt ciphertext as long as the longest encrypt output', () => {
    // 3 bytes per character is the worst case of UTF-8; 48 bytes of framing; base64 is 4 characters per 3 bytes.
    const longest = Math.ceil((MAX_TEXT * 3 + 48) / 3) * 4;
    expect(MAX_CIPHERTEXT).toBeGreaterThanOrEqual(longest);
  });

  it('bounds the passphrase from 1 to 1,024 characters', () => {
    for (const m of tool.modes) {
      const base = m.id === 'encrypt' ? { text: 'a' } : { ciphertext: 'a' };
      expect(v.safeParse(m.input, { ...base, passphrase: '' }).success).toBe(false);
      expect(v.safeParse(m.input, { ...base, passphrase: 'p'.repeat(1_024) }).success).toBe(true);
      expect(v.safeParse(m.input, { ...base, passphrase: 'p'.repeat(1_025) }).success).toBe(false);
    }
  });

  it('is secret in both modes, with no URL or stored fields, and keeps the old slug as an alias', () => {
    for (const m of tool.modes) {
      expect(m.secret).toBe(true);
      expect(m.heavy).toBe(true);
      expect(m.urlFields ?? []).toEqual([]);
      expect(m.persistFields ?? []).toEqual([]);
    }
    expect(tool.aliases).toContainEqual({ slug: 'encryption', mode: 'encrypt' });
  });
});
