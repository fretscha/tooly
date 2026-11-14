import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword, type PasswordSource } from './bcrypt.ts';

// Core cannot import createFixedDeps from @tooly/tools, so this is a minimal seeded source (mulberry32; not secure).
function seeded(seed = 7): PasswordSource {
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

// Reference hashes made with Apache htpasswd.
const H4 = '$2y$04$cAWqg/SwxXzTDo/eUR.9f.6JbkB3QSb4bYGNhD35kDj17iaIJWrHC'; // "correct horse"
const H10 = '$2y$10$2treNCu3dSqOR73rZCtQuugDhTH3pRuCBbrKijeeIc73LlFJ0xPDC'; // "pässword👋"

describe('bcrypt', () => {
  it('verifies reference hashes', () => {
    expect(verifyPassword({ password: 'correct horse', hash: H4 })).toBe(true);
    expect(verifyPassword({ password: 'correct horsf', hash: H4 })).toBe(false);
    expect(verifyPassword({ password: 'pässword👋', hash: H10 })).toBe(true);
  });

  it('hashes with injected salt and verifies its own output', () => {
    const hash = hashPassword({ password: 'correct horse', cost: 4 }, seeded(3));
    expect(hash).toMatch(/^\$2b\$04\$[./A-Za-z0-9]{53}$/);
    expect(hash).toBe(hashPassword({ password: 'correct horse', cost: 4 }, seeded(3)));
    expect(hash).not.toBe(hashPassword({ password: 'correct horse', cost: 4 }, seeded(4)));
    expect(verifyPassword({ password: 'correct horse', hash })).toBe(true);
  });

  it('passwords over 72 bytes are refused, counted in UTF-8 bytes', () => {
    expect(() => hashPassword({ password: 'a'.repeat(72), cost: 4 }, seeded())).not.toThrow();
    expect(() => hashPassword({ password: '👋'.repeat(18), cost: 4 }, seeded())).not.toThrow();
    for (const password of ['a'.repeat(73), '👋'.repeat(18) + 'a'])
      expect(() => hashPassword({ password, cost: 4 }, seeded())).toThrow(
        expect.objectContaining({ code: 'password-too-long', field: 'password' }),
      );
    expect(() => verifyPassword({ password: 'a'.repeat(73), hash: H4 })).toThrow(
      expect.objectContaining({ code: 'password-too-long' }),
    );
  });

  it('refuses a cost outside the range before any work', () => {
    for (const cost of [3, 15, 4.5])
      expect(() => hashPassword({ password: 'x', cost }, seeded())).toThrow(
        expect.objectContaining({ code: 'invalid-cost', field: 'cost' }),
      );
  });

  it('a lone surrogate is invalid-unicode', () => {
    expect(() => hashPassword({ password: '\ud800', cost: 4 }, seeded())).toThrow(
      expect.objectContaining({ code: 'invalid-unicode', field: 'password' }),
    );
  });

  it('a hash that asks for too much work is refused before any work', () => {
    const started = performance.now();
    expect(() => verifyPassword({ password: 'x', hash: H4.replace('$04$', '$31$') })).toThrow(
      expect.objectContaining({ code: 'cost-too-high', field: 'hash' }),
    );
    expect(performance.now() - started).toBeLessThan(100);
  });

  it.each(['', 'nope', '$2b$10$short', '$1$abc$def', H4.slice(0, -1), H4 + 'x', H4.replace('$04$', '$4$')])(
    '%j is not a bcrypt hash',
    (hash) => {
      expect(() => verifyPassword({ password: 'x', hash })).toThrow(
        expect.objectContaining({ code: 'invalid-hash', field: 'hash' }),
      );
    },
  );

  it('a cost below the minimum is not accepted for verification either', () => {
    expect(() => verifyPassword({ password: 'x', hash: H4.replace('$04$', '$03$') })).toThrow(
      expect.objectContaining({ code: 'invalid-hash', field: 'hash' }),
    );
  });

  it('error messages never contain the password or the hash', () => {
    expect.assertions(1);
    try {
      verifyPassword({ password: 'sekrit-value', hash: 'sekrit-hash' });
    } catch (error) {
      expect((error as Error).message).not.toContain('sekrit');
    }
  });
});
