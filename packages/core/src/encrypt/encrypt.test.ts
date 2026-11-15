import { createCipheriv, createDecipheriv, pbkdf2Sync } from 'node:crypto';
import fc from 'fast-check';
import { afterEach, describe, expect, it, test, vi } from 'vitest';
import { decryptText, encryptText, PBKDF2_ITERATIONS, type EncryptSource } from './encrypt.ts';

// Core cannot import createFixedDeps from @tooly/tools, so this is a minimal seeded source (mulberry32; not secure).
function seeded(seed = 1): EncryptSource {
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

const enc = (text: string, passphrase = 'correct-horse', seed = 1) => encryptText({ text, passphrase }, seeded(seed));
const failed: unknown = expect.objectContaining({
  code: 'decrypt-failed',
  message: 'Wrong passphrase, or the ciphertext was changed.',
});
const notCiphertext: unknown = expect.objectContaining({ code: 'invalid-ciphertext', field: 'ciphertext' });
const LEGACY = 'U2FsdGVkX18BAgMEBQYHCMmg1GuNYt9I1Lso4fz9jhk=';

describe('encryptText / decryptText', () => {
  it('uses 600,000 PBKDF2 iterations', () => {
    expect(PBKDF2_ITERATIONS).toBe(600_000);
  });

  it('round trips, and the framing is the documented one', { timeout: 30_000 }, async () => {
    const ciphertext = await enc('hello 👋');
    expect(await decryptText({ ciphertext, passphrase: 'correct-horse' })).toEqual({
      text: 'hello 👋',
      format: 'tooly-v1',
    });
    const raw = Buffer.from(ciphertext, 'base64');
    expect(raw.subarray(0, 4).toString('latin1')).toBe('TLY1');
    const key = pbkdf2Sync('correct-horse', raw.subarray(4, 20), 600_000, 32, 'sha256');
    const d = createDecipheriv('aes-256-gcm', key, raw.subarray(20, 32));
    d.setAAD(raw.subarray(0, 4));
    d.setAuthTag(raw.subarray(-16));
    expect(Buffer.concat([d.update(raw.subarray(32, -16)), d.final()]).toString()).toBe('hello 👋');
  });

  it('takes the salt first and the IV second from the injected source, one call each', async () => {
    const calls: number[] = [];
    const source = seeded(3);
    const reference = seeded(3);
    const salt = reference.randomBytes(16);
    const iv = reference.randomBytes(12);
    const ciphertext = await encryptText(
      { text: 'a', passphrase: 'p' },
      {
        randomBytes: (n) => {
          calls.push(n);
          return source.randomBytes(n);
        },
      },
    );
    const raw = Buffer.from(ciphertext, 'base64');
    expect(calls).toEqual([16, 12]);
    expect(raw.subarray(4, 20)).toEqual(Buffer.from(salt));
    expect(raw.subarray(20, 32)).toEqual(Buffer.from(iv));
  });

  it('same seed gives the same ciphertext, another seed a different one', async () => {
    expect(await enc('a')).toBe(await enc('a'));
    expect(await enc('a', 'correct-horse', 2)).not.toBe(await enc('a'));
  });

  it('refuses a lone surrogate in the text or the passphrase', async () => {
    await expect(enc('\ud800')).rejects.toThrow(expect.objectContaining({ code: 'invalid-unicode', field: 'text' }));
    await expect(enc('a', '\ud800')).rejects.toThrow(
      expect.objectContaining({ code: 'invalid-unicode', field: 'passphrase' }),
    );
    await expect(decryptText({ ciphertext: await enc('a'), passphrase: '\ud800' })).rejects.toThrow(
      expect.objectContaining({ code: 'invalid-unicode', field: 'passphrase' }),
    );
  });

  it('reads the OpenSSL legacy format', async () => {
    // printf 'hello tooly' | openssl enc -aes-256-cbc -md md5 -S 0102030405060708 -pass pass:correct-horse, with the header prepended
    expect(await decryptText({ ciphertext: LEGACY, passphrase: 'correct-horse' })).toEqual({
      text: 'hello tooly',
      format: 'openssl-legacy',
    });
    await expect(decryptText({ ciphertext: LEGACY, passphrase: 'wrong' })).rejects.toThrow(failed);
  });

  it('every kind of tampering gives the same error', { timeout: 30_000 }, async () => {
    const good = Buffer.from(await enc('some secret text'), 'base64');
    await expect(decryptText({ ciphertext: good.toString('base64'), passphrase: 'wrong' })).rejects.toThrow(failed);
    for (const index of [4, 20, 32, good.length - 1]) {
      // salt, iv, body, tag
      const bad = Buffer.from(good);
      bad[index] = (bad[index] ?? 0) ^ 1;
      await expect(decryptText({ ciphertext: bad.toString('base64'), passphrase: 'correct-horse' })).rejects.toThrow(
        failed,
      );
    }
    await expect(
      decryptText({ ciphertext: good.subarray(0, -1).toString('base64'), passphrase: 'correct-horse' }),
    ).rejects.toThrow(failed);
  });

  it('turns authentic text that is not valid UTF-8 into the same error', { timeout: 30_000 }, async () => {
    // Made with the independent oracle, so authentication succeeds and only the text decoder can refuse.
    const salt = Buffer.alloc(16, 7);
    const iv = Buffer.alloc(12, 9);
    const key = pbkdf2Sync('pw', salt, 600_000, 32, 'sha256');
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from('TLY1'));
    const body = Buffer.concat([cipher.update(Buffer.from([0xff, 0xfe, 0xfd])), cipher.final()]);
    const raw = Buffer.concat([Buffer.from('TLY1'), salt, iv, body, cipher.getAuthTag()]);
    await expect(decryptText({ ciphertext: raw.toString('base64'), passphrase: 'pw' })).rejects.toThrow(failed);
  });

  test.each([
    '',
    '!!!',
    'AAAA',
    Buffer.from('TLY2' + 'x'.repeat(60)).toString('base64'),
    Buffer.from('TLY1short').toString('base64'),
    Buffer.from('Salted__12345678' + 'x'.repeat(15)).toString('base64'),
    Buffer.from('Salted__12345678').toString('base64'),
  ])('%j is not a ciphertext', async (ciphertext) => {
    await expect(decryptText({ ciphertext, passphrase: 'p' })).rejects.toThrow(notCiphertext);
  });

  it('does not put the received value in the message', async () => {
    const error = await decryptText({ ciphertext: 'not*base64*secretvalue', passphrase: 'p' }).catch(
      (e: unknown) => e as Error,
    );
    expect(error).toMatchObject({ code: 'invalid-ciphertext' });
    expect((error as Error).message).not.toContain('secretvalue');
  });

  it('ignores line breaks and spaces in a pasted ciphertext', { timeout: 30_000 }, async () => {
    const wrapped = (await enc('x'.repeat(200))).replace(/(.{64})/g, '$1\r\n') + '  \n';
    expect((await decryptText({ ciphertext: wrapped, passphrase: 'correct-horse' })).text).toBe('x'.repeat(200));
  });

  it('accepts the largest text, and its ciphertext fits the decrypt bound', { timeout: 60_000 }, async () => {
    const ciphertext = await enc('\u{ffff}'.repeat(1_000_000)); // 3 bytes per character, the worst case
    expect(ciphertext.length).toBeLessThanOrEqual(4_100_000);
    expect((await decryptText({ ciphertext, passphrase: 'correct-horse' })).text).toHaveLength(1_000_000);
  });

  it('round trips any text and passphrase', { timeout: 120_000 }, async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ unit: 'binary', maxLength: 200 }),
        fc.string({ unit: 'binary', minLength: 1, maxLength: 64 }),
        fc.integer({ min: 0, max: 1000 }),
        async (text, passphrase, seed) => {
          const ciphertext = await encryptText({ text, passphrase }, seeded(seed));
          expect(await decryptText({ ciphertext, passphrase })).toEqual({ text, format: 'tooly-v1' });
        },
      ),
      { numRuns: 5 },
    );
  });
});

// A page served over plain http:// on a LAN host has a crypto object without subtle.
describe('without WebCrypto', () => {
  const unavailable: unknown = expect.objectContaining({
    code: 'webcrypto-unavailable',
    message: 'This tool needs WebCrypto, which browsers offer only on a secure page (HTTPS or localhost).',
  });
  const withoutSubtle = () =>
    vi.stubGlobal('crypto', { getRandomValues: globalThis.crypto.getRandomValues.bind(globalThis.crypto) });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('encrypt says WebCrypto is missing', async () => {
    withoutSubtle();
    await expect(enc('hello')).rejects.toThrow(unavailable);
  });

  it('decrypt of a valid ciphertext with the right passphrase says WebCrypto is missing, not decrypt-failed', async () => {
    const ciphertext = await enc('hello');
    withoutSubtle();
    await expect(decryptText({ ciphertext, passphrase: 'correct-horse' })).rejects.toThrow(unavailable);
  });

  it('decrypt of a legacy ciphertext says WebCrypto is missing', async () => {
    withoutSubtle();
    await expect(decryptText({ ciphertext: LEGACY, passphrase: 'p' })).rejects.toThrow(unavailable);
  });
});
