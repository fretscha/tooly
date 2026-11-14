import { describe, expect, it } from 'vitest';
import { newTotpSecret, totpCodes, verifyTotp, type TotpAlgorithm, type TotpDeps } from './totp.ts';

// Core cannot import createFixedDeps from @tooly/tools, so this is a minimal seeded source (mulberry32; not secure).
function createFixedDeps({ now = new Date(0), seed = 7 }: { now?: Date; seed?: number } = {}): TotpDeps {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  return {
    now: () => now,
    randomBytes: (length) => Uint8Array.from({ length }, () => Math.floor(next() * 256)),
  };
}

const at = (seconds: number) => createFixedDeps({ now: new Date(seconds * 1000) });
// RFC 6238 Appendix B seeds: the ASCII strings "12345678901234567890" (20 bytes), repeated to 32 and 64 bytes.
const S1 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const S256 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZA====';
const S512 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNA=';
const p = (secret: string, algorithm: TotpAlgorithm = 'sha1', digits = 6) => ({
  secret,
  algorithm,
  digits,
  period: 30,
});

describe('totpCodes', () => {
  it('matches the RFC 6238 vectors', () => {
    expect(totpCodes(p(S1), at(59))).toEqual({
      previous: '755224',
      current: '287082',
      next: '359152',
      remainingSeconds: 1,
    });
    expect(totpCodes(p(S1, 'sha1', 8), at(59)).current).toBe('94287082');
    expect(totpCodes(p(S256, 'sha256', 8), at(59)).current).toBe('46119246');
    expect(totpCodes(p(S512, 'sha512', 8), at(59)).current).toBe('90693936');
    expect(totpCodes(p(S1, 'sha1', 8), at(1_111_111_109)).current).toBe('07081804');
    expect(totpCodes(p(S1), at(60)).remainingSeconds).toBe(30);
  });

  it('works in the first period, where there is no earlier counter', () => {
    const codes = totpCodes(p(S1), at(5));
    expect(codes.current).toMatch(/^\d{6}$/);
    expect(codes.previous).toMatch(/^\d{6}$/);
    expect(codes.remainingSeconds).toBe(25);
  });

  it('reads secrets leniently', () => {
    const messy = 'gezd gnbv gy3t qojq gezd gnbv gy3t qojq';
    expect(totpCodes(p(messy), at(59)).current).toBe('287082');
    expect(totpCodes(p(S256.replaceAll('=', ''), 'sha256', 8), at(59)).current).toBe('46119246');
  });

  it.each(['', '1', 'GEZD!', 'ÄÖ', 'A', '   ', 'ß', 'ſ', 'ı', 'ﬀ', 'GEZDGNBVGY3TQOJſ', 'GEZDGNBVGY3TQOJı'])(
    '%j is not a secret',
    (secret) => {
      const error = (() => {
        try {
          totpCodes(p(secret), at(59));
        } catch (e) {
          return e as Error;
        }
      })();
      expect(error).toMatchObject({ code: 'invalid-secret', field: 'secret' });
      // A one-character secret cannot be told apart from the letters of the fixed message.
      if (secret.trim().length > 1) expect(error?.message).not.toContain(secret.trim());
    },
  );
});

describe('verifyTotp', () => {
  const v = (code: string, window: number) => verifyTotp({ ...p(S1), code, window }, at(59));
  it('reports validity and the offset in periods', () => {
    expect(v('287082', 0)).toEqual({ valid: true, delta: 0 });
    expect(v('755224', 1)).toEqual({ valid: true, delta: -1 });
    expect(v('359152', 1)).toEqual({ valid: true, delta: 1 });
    expect(v('755224', 0)).toEqual({ valid: false });
    expect(v('94287082', 1)).toEqual({ valid: false });
  });

  it('rejects a malformed secret with invalid-secret', () => {
    expect(() => verifyTotp({ ...p('1'), code: '287082', window: 1 }, at(59))).toThrow(
      expect.objectContaining({ code: 'invalid-secret' }),
    );
  });
});

describe('newTotpSecret', () => {
  it('is 20 bytes of injected randomness', () => {
    const { secret } = newTotpSecret(createFixedDeps({ seed: 9 }));
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(newTotpSecret(createFixedDeps({ seed: 9 })).secret).toBe(secret);
    expect(newTotpSecret(createFixedDeps({ seed: 10 })).secret).not.toBe(secret);
  });
});
