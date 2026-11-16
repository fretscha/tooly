import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { bip39Tool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('bip39 manifest', () => {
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

describe('bip39 modes', () => {
  it('are all secret and keep their values out of the URL and storage', () => {
    for (const mode of tool.modes) {
      expect(mode.secret).toBe(true);
      expect(mode.urlFields).toBeUndefined();
      expect(mode.persistFields).toBeUndefined();
    }
  });

  it('accepts only 12 to 24 words in steps of 3', () => {
    const input = tool.modes[0]?.input;
    if (!input) throw new Error('bip39 has no mode');
    for (const words of [12, 15, 18, 21, 24]) expect(v.safeParse(input, { words }).success).toBe(true);
    for (const words of [0, 9, 13, 27, 12.5]) expect(v.safeParse(input, { words }).success).toBe(false);
    expect(v.parse(input, {})).toEqual({ words: 12, language: 'english' });
  });

  it('offers the ten word lists', () => {
    const input = tool.modes[1]?.input;
    if (!input) throw new Error('bip39 has no from-entropy mode');
    expect(v.safeParse(input, { entropy: '00'.repeat(16), language: 'klingon' }).success).toBe(false);
    expect(v.safeParse(input, { entropy: '00'.repeat(16), language: 'traditional-chinese' }).success).toBe(true);
  });

  it('turns the example entropy into the example mnemonic and back', async () => {
    const fromEntropy = tool.modes.find((mode) => mode.id === 'from-entropy');
    const toEntropy = tool.modes.find((mode) => mode.id === 'to-entropy');
    if (!fromEntropy || !toEntropy) throw new Error('bip39 lacks a conversion mode');
    const mnemonic = await fromEntropy.run(v.parse(fromEntropy.input, fromEntropy.example), createFixedDeps());
    const entropy = await toEntropy.run(v.parse(toEntropy.input, toEntropy.example), createFixedDeps());
    expect(mnemonic).toEqual({
      mnemonic: 'legal winner thank year wave sausage worth useful legal winner thank yellow',
    });
    expect(entropy).toEqual({ entropy: '7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f' });
  });
});
