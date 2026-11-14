import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { ToolError } from '../errors.ts';
import { entropyToMnemonic, generateMnemonic, mnemonicToEntropy, type Bip39Language } from './bip39.ts';

// Core cannot import createFixedDeps from @tooly/tools, so this is a minimal seeded source (mulberry32; not secure).
function seeded(seed = 7) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  return { randomBytes: (n: number) => Uint8Array.from({ length: n }, () => Math.floor(next() * 256)) };
}

const V = [
  [
    '00000000000000000000000000000000',
    'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about',
  ],
  ['7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f', 'legal winner thank year wave sausage worth useful legal winner thank yellow'],
  ['ffffffffffffffffffffffffffffffff', 'zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo wrong'],
] as const;

const LANGUAGES: Bip39Language[] = [
  'english',
  'czech',
  'french',
  'italian',
  'japanese',
  'korean',
  'portuguese',
  'simplified-chinese',
  'spanish',
  'traditional-chinese',
];

describe('bip39', () => {
  test.each(V)('vector %s', async (entropy, mnemonic) => {
    expect(await entropyToMnemonic({ entropy, language: 'english' })).toBe(mnemonic);
    expect(await mnemonicToEntropy({ mnemonic, language: 'english' })).toBe(entropy);
  });

  test('pasted mnemonics are normalised', async () => {
    const messy = '  Legal  WINNER thank\nyear wave\tsausage worth useful legal winner thank yellow \n';
    expect(await mnemonicToEntropy({ mnemonic: messy, language: 'english' })).toBe(V[1][0]);
  });

  test('Japanese uses the ideographic space and reads either', async () => {
    const mnemonic = await entropyToMnemonic({ entropy: V[1][0], language: 'japanese' });
    expect(mnemonic.split('　')).toHaveLength(12);
    expect(await mnemonicToEntropy({ mnemonic, language: 'japanese' })).toBe(V[1][0]);
    const ascii = mnemonic.replaceAll('　', ' ').normalize('NFC');
    expect(await mnemonicToEntropy({ mnemonic: ascii, language: 'japanese' })).toBe(V[1][0]);
  });

  test('generate uses the injected randomness', async () => {
    const a = await generateMnemonic({ words: 24, language: 'english' }, seeded(5));
    expect(a.mnemonic.split(' ')).toHaveLength(24);
    expect(a.entropy).toMatch(/^[0-9a-f]{64}$/);
    expect(await mnemonicToEntropy({ mnemonic: a.mnemonic, language: 'english' })).toBe(a.entropy);
    expect(a).toEqual(await generateMnemonic({ words: 24, language: 'english' }, seeded(5)));
  });

  test('generate refuses a word count that is not 12, 15, 18, 21 or 24', async () => {
    for (const words of [0, 11, 13, 27, 12.5])
      await expect(generateMnemonic({ words, language: 'english' }, seeded())).rejects.toMatchObject({
        code: 'invalid-words',
        field: 'words',
      });
  });

  test('errors name the problem, never a word', async () => {
    const fail = (run: Promise<unknown>) =>
      run.then(
        () => new ToolError('did-not-throw', 'the call did not throw'),
        (e: unknown) => e as ToolError,
      );
    const bad = (mnemonic: string) => fail(mnemonicToEntropy({ mnemonic, language: 'english' }));

    const count = await bad('abandon abandon');
    expect(count.code).toBe('invalid-mnemonic');
    expect(count.message).toContain('12, 15, 18, 21 or 24');

    const unknown = await bad(V[0][1].replace('about', 'xyzzyq'));
    expect(unknown.code).toBe('invalid-mnemonic');
    expect(unknown.message).toContain('word 12');
    expect(unknown.message).not.toContain('xyzzyq');

    const checksum = await bad(V[0][1].replace('about', 'abandon'));
    expect(checksum.code).toBe('invalid-mnemonic');
    expect(checksum.message).toContain('checksum');
    expect(checksum.message).not.toContain('abandon');

    for (const entropy of ['', '00', '0'.repeat(33), '0'.repeat(66), 'zz'.repeat(16)])
      expect((await fail(entropyToMnemonic({ entropy, language: 'english' }))).field).toBe('entropy');
  });

  test('entropy of the wrong length and the wrong characters have their own codes', async () => {
    await expect(entropyToMnemonic({ entropy: '00', language: 'english' })).rejects.toMatchObject({
      code: 'invalid-entropy',
    });
    await expect(entropyToMnemonic({ entropy: 'zz'.repeat(16), language: 'english' })).rejects.toMatchObject({
      code: 'invalid-hex',
    });
  });

  test('every language round-trips entropy of every allowed size', async () => {
    const sizes = fc.constantFrom(16, 20, 24, 28, 32);
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...LANGUAGES),
        sizes.chain((n) => fc.uint8Array({ minLength: n, maxLength: n })),
        async (language, bytes) => {
          const entropy = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
          const mnemonic = await entropyToMnemonic({ entropy, language });
          expect(await mnemonicToEntropy({ mnemonic, language })).toBe(entropy);
        },
      ),
      { numRuns: 100 },
    );
  });
});
