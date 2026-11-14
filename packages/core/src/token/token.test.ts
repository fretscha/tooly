import { describe, expect, it } from 'vitest';
import { generateToken, type TokenInput, type TokenSource } from './token.ts';

type Class = 'uppercase' | 'lowercase' | 'numbers' | 'symbols';

// Core cannot import createFixedDeps from @tooly/tools, so this is a minimal seeded source (mulberry32; not secure).
function seeded(seed = 7): TokenSource {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  return { randomBytes: (n) => Uint8Array.from({ length: n }, () => Math.floor(next() * 256)) };
}

const cycle = (): TokenSource => {
  let next = 0;
  return { randomBytes: (n) => Uint8Array.from({ length: n }, () => next++ % 256) };
};

const only = (cls: Class, length: number): TokenInput => ({
  length,
  uppercase: false,
  lowercase: false,
  numbers: false,
  symbols: false,
  [cls]: true,
});

const SYMBOLS = '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~';

describe('generateToken', () => {
  it('uses every character equally often (no modulo bias)', () => {
    // 26 letters: bytes 0..233 are used (9 per letter), 234..255 are thrown away.
    const out = generateToken(only('lowercase', 234), cycle());
    const counts = new Map<string, number>();
    for (const ch of out) counts.set(ch, (counts.get(ch) ?? 0) + 1);
    expect([...counts.values()]).toEqual(Array.from({ length: 26 }, () => 9));
  });

  it('asks for more bytes when a batch is mostly rejected', () => {
    // For 10 digits only bytes below 250 count, so a batch of 255s yields nothing.
    let calls = 0;
    const source: TokenSource = {
      randomBytes: (n) => {
        calls += 1;
        return Uint8Array.from({ length: n }, (_, i) => (calls < 3 ? 255 : i % 250));
      },
    };
    expect(generateToken(only('numbers', 5), source)).toMatch(/^\d{5}$/);
    expect(calls).toBe(3);
  });

  it('honours the length and each alphabet', () => {
    expect(generateToken(only('numbers', 512), seeded())).toMatch(/^\d{512}$/);
    expect(generateToken(only('symbols', 64), seeded())).toMatch(/^[!-/:-@[-`{-~]{64}$/);
    expect(generateToken(only('uppercase', 100), seeded())).toMatch(/^[A-Z]{100}$/);
    expect(generateToken(only('lowercase', 1), seeded())).toMatch(/^[a-z]$/);
  });

  it('offers exactly the 32 documented symbols', () => {
    expect(SYMBOLS).toHaveLength(32);
    const seen = new Set(generateToken(only('symbols', 512), seeded(3)));
    expect([...seen].every((ch) => SYMBOLS.includes(ch))).toBe(true);
    expect(seen.size).toBe(32);
  });

  it('draws from the union of the selected classes', () => {
    const all = generateToken(
      { length: 400, uppercase: true, lowercase: true, numbers: true, symbols: true },
      seeded(),
    );
    for (const re of [/[A-Z]/, /[a-z]/, /\d/, /[!-/:-@[-`{-~]/]) expect(all).toMatch(re);
  });

  it('is deterministic for a given source', () => {
    expect(generateToken(only('lowercase', 20), seeded(7))).toBe(generateToken(only('lowercase', 20), seeded(7)));
    expect(generateToken(only('lowercase', 20), seeded(7))).not.toBe(generateToken(only('lowercase', 20), seeded(8)));
  });

  it('refuses a request with no character class', () => {
    expect(() =>
      generateToken({ length: 8, uppercase: false, lowercase: false, numbers: false, symbols: false }, seeded()),
    ).toThrow(expect.objectContaining({ code: 'empty-alphabet' }));
  });
});
