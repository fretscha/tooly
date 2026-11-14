import { CompactSign, exportJWK, exportPKCS8, exportSPKI, generateKeyPair } from 'jose';
import { describe, expect, it } from 'vitest';
import {
  OVERSIZED_RSA_PRIVATE_JWK,
  OVERSIZED_RSA_PRIVATE_PEM,
  OVERSIZED_RSA_PUBLIC_JWK,
  OVERSIZED_RSA_PUBLIC_PEM,
} from './fixtures/oversizedRsaKey.ts';
import { decodeJwt, signJwt, verifyJwt, type JwtAlg } from './jwt.ts';

const now = new Date(1_700_000_000_000);
const encoder = new TextEncoder();
const NONE = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiIxIn0.';

function b64url(value: unknown): string {
  return btoa(JSON.stringify(value)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

async function keyPair(alg: string, extractable = true) {
  const pair = await generateKeyPair(alg, { extractable });
  return {
    privatePem: await exportPKCS8(pair.privateKey),
    publicPem: await exportSPKI(pair.publicKey),
    privateJwk: JSON.stringify(await exportJWK(pair.privateKey)),
    publicJwk: JSON.stringify(await exportJWK(pair.publicKey)),
  };
}

let rsaPrivatePem: string | undefined;
async function rs256Token(): Promise<string> {
  rsaPrivatePem ??= (await keyPair('RS256')).privatePem;
  return (await signJwt({ payload: {}, key: rsaPrivatePem, alg: 'RS256' })).token;
}

describe('decodeJwt', () => {
  // Pretty-printed (CLI, web view) a nested claim costs indentation per line: 2,000 levels in a 5 kB token printed as
  // 8 MB. A depth cap keeps the printed size linear in the token length.
  it('refuses a header or payload nested more than 64 levels deep and accepts 64', () => {
    const nested = (depth: number): unknown => {
      let value: unknown = 1;
      for (let i = 1; i < depth; i++) value = [value];
      return { a: value };
    };
    const signature = 'c2ln';
    const header = b64url({ alg: 'none' });
    expect(decodeJwt(`${header}.${b64url(nested(64))}.${signature}`).payload).toEqual(nested(64));
    for (const token of [
      `${header}.${b64url(nested(65))}.${signature}`,
      `${b64url({ alg: 'none', x: nested(64) })}.${b64url({})}.${signature}`,
      `${header}.${b64url({ a: JSON.parse(`${'['.repeat(2000)}${']'.repeat(2000)}`) as unknown })}.${signature}`,
    ]) {
      expect(() => decodeJwt(token)).toThrow(
        expect.objectContaining({
          code: 'invalid-jwt',
          message: expect.stringMatching(/nested more than 64/) as string,
        }),
      );
    }
  });

  it('decodes header, payload and returns the raw signature', async () => {
    const { token } = await signJwt({ payload: { sub: '1', exp: 1_800_000_000 }, key: 'secret', alg: 'HS256' });
    const decoded = decodeJwt(token);
    expect(decoded.payload).toEqual({ sub: '1', exp: 1_800_000_000 });
    expect(decoded.header).toEqual({ typ: 'JWT', alg: 'HS256' });
    expect(decoded.signature).toBe(token.split('.')[2]);
  });

  it('rejects malformed tokens', () => {
    for (const bad of [
      'a.b',
      '!!.!!.!!',
      'a.b.c.d',
      '',
      `${b64url([1])}.${b64url({})}.x`,
      `${b64url({})}.${b64url('s')}.x`,
    ]) {
      expect(() => decodeJwt(bad), bad).toThrow(expect.objectContaining({ code: 'invalid-jwt' }));
    }
  });
});

const nestedIn = (depth: number): Record<string, unknown> => {
  let value: unknown = 1;
  for (let i = 1; i < depth; i++) value = [value];
  return { a: value };
};

describe('signJwt nesting cap', () => {
  // Same cap as the decode path: a token this tool signs must be one it can decode and print.
  it('signs a payload or header nested 64 levels deep and decodes it again', async () => {
    const { token } = await signJwt({
      payload: nestedIn(64),
      header: { x: nestedIn(63) },
      key: 'secret',
      alg: 'HS256',
    });
    expect(decodeJwt(token).payload).toEqual(nestedIn(64));
  });

  it('refuses a payload nested deeper than 64 levels with the decode error code', async () => {
    for (const depth of [65, 2000]) {
      await expect(signJwt({ payload: nestedIn(depth), key: 'secret', alg: 'HS256' })).rejects.toMatchObject({
        code: 'invalid-jwt',
        message: expect.stringMatching(/nested more than 64/) as string,
      });
    }
  });

  it('refuses a header nested deeper than 64 levels', async () => {
    await expect(
      signJwt({ payload: {}, header: { x: nestedIn(65) }, key: 'secret', alg: 'HS256' }),
    ).rejects.toMatchObject({ code: 'invalid-jwt' });
  });
});

describe('verifyJwt nesting cap', () => {
  it('refuses a token whose payload or header is nested deeper than 64 levels', async () => {
    const signature = 'c2ln';
    for (const token of [
      `${b64url({ alg: 'HS256' })}.${b64url(nestedIn(65))}.${signature}`,
      `${b64url({ alg: 'HS256', x: nestedIn(65) })}.${b64url({})}.${signature}`,
    ]) {
      await expect(verifyJwt({ token, key: 'secret', now })).rejects.toMatchObject({
        code: 'invalid-jwt',
        message: expect.stringMatching(/nested more than 64/) as string,
      });
    }
  });

  it('still verifies a token nested exactly 64 levels deep', async () => {
    const { token } = await signJwt({ payload: nestedIn(64), key: 'secret', alg: 'HS256' });
    expect(await verifyJwt({ token, key: 'secret', now })).toMatchObject({ signatureValid: true });
  });
});

describe('verifyJwt with HMAC', () => {
  it('verifies and reports expiry independently of the signature', async () => {
    const { token } = await signJwt({ payload: { sub: '1', exp: 1_800_000_000 }, key: 'secret', alg: 'HS256' });
    expect(await verifyJwt({ token, key: 'secret', now })).toMatchObject({ signatureValid: true, expired: false });
    expect(await verifyJwt({ token, key: 'secret', now: new Date(1_900_000_000_000) })).toMatchObject({
      signatureValid: true,
      expired: true,
    });
    expect(await verifyJwt({ token, key: 'wrong', now })).toMatchObject({ signatureValid: false });
  });

  it('treats exp as expired at exactly now and nbf in the future as not yet valid', async () => {
    const { token } = await signJwt({ payload: { exp: 1_700_000_000, nbf: 1_700_000_100 }, key: 'k', alg: 'HS256' });
    expect(await verifyJwt({ token, key: 'k', now })).toMatchObject({
      signatureValid: true,
      expired: true,
      notYetValid: true,
    });
  });

  it('ignores non-numeric exp and nbf', async () => {
    const { token } = await signJwt({ payload: { exp: '1', nbf: 'later' }, key: 'k', alg: 'HS256' });
    expect(await verifyJwt({ token, key: 'k', now })).toMatchObject({
      signatureValid: true,
      expired: false,
      notYetValid: false,
    });
  });

  it('reports a tampered payload as an invalid signature, not an error', async () => {
    const { token } = await signJwt({ payload: { sub: '1' }, key: 'k', alg: 'HS256' });
    const [h = '', , s = ''] = token.split('.');
    const tampered = `${h}.${b64url({ sub: '2' })}.${s}`;
    expect(await verifyJwt({ token: tampered, key: 'k', now })).toMatchObject({ signatureValid: false });
  });

  it('throws invalid-jwt for structurally invalid tokens', async () => {
    await expect(verifyJwt({ token: 'a.b', key: 'k', now })).rejects.toMatchObject({ code: 'invalid-jwt' });
  });
});

describe('verifyJwt security', () => {
  it.each([NONE, `${b64url({ alg: 'NONE' })}.${b64url({})}.`, `${b64url({ alg: 'None' })}.${b64url({})}.`])(
    'rejects alg none in any casing',
    async (token) => {
      expect(await verifyJwt({ token, key: 'secret', now })).toMatchObject({
        signatureValid: false,
        expired: false,
        notYetValid: false,
        reason: expect.stringMatching(/alg/) as string,
      });
    },
  );

  it('rejects an algorithm outside the supported list', async () => {
    const token = `${b64url({ alg: 'HS1' })}.${b64url({})}.abc`;
    expect(await verifyJwt({ token, key: 'secret', now })).toMatchObject({
      signatureValid: false,
      reason: expect.stringMatching(/alg/) as string,
    });
  });

  it('defeats algorithm confusion: HS256 token signed with the public PEM text', async () => {
    const { publicPem } = await keyPair('RS256');
    const forged = await new CompactSign(encoder.encode('{"sub":"admin"}'))
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .sign(encoder.encode(publicPem));
    expect(await verifyJwt({ token: forged, key: publicPem, now })).toMatchObject({ signatureValid: false });
  });

  it('defeats algorithm confusion with a public JWK too', async () => {
    const { publicJwk } = await keyPair('RS256');
    const forged = await new CompactSign(encoder.encode('{}'))
      .setProtectedHeader({ alg: 'HS256' })
      .sign(encoder.encode(publicJwk));
    expect(await verifyJwt({ token: forged, key: publicJwk, now })).toMatchObject({ signatureValid: false });
  });

  it('does not let an asymmetric token verify against a plain secret', async () => {
    const { privatePem } = await keyPair('RS256');
    const { token } = await signJwt({ payload: {}, key: privatePem, alg: 'RS256' });
    expect(await verifyJwt({ token, key: 'secret', now })).toMatchObject({ signatureValid: false });
  });

  it('rejects PEM-looking garbage instead of using it as an HMAC secret', async () => {
    const token = await rs256Token();
    await expect(verifyJwt({ token, key: '-----BEGIN PUBLIC KEY-----\nnope', now })).rejects.toMatchObject({
      code: 'invalid-key',
    });
  });

  it('rejects JSON-looking keys that are not importable JWKs', async () => {
    const token = await rs256Token();
    await expect(verifyJwt({ token, key: '{"kty":"RSA"}', now })).rejects.toMatchObject({ code: 'invalid-key' });
    await expect(verifyJwt({ token, key: '{"foo":1}', now })).rejects.toMatchObject({ code: 'invalid-key' });
  });

  it('reports an unusable key as invalid-key whatever the token alg is', async () => {
    const hs = (await signJwt({ payload: {}, key: 'k', alg: 'HS256' })).token;
    await expect(verifyJwt({ token: hs, key: '-----BEGIN PUBLIC KEY-----\nnope', now })).rejects.toMatchObject({
      code: 'invalid-key',
    });
    await expect(verifyJwt({ token: hs, key: '{"kty":"RSA"}', now })).rejects.toMatchObject({ code: 'invalid-key' });
    await expect(verifyJwt({ token: hs, key: '{"foo":1}', now })).rejects.toMatchObject({ code: 'invalid-key' });
  });

  it('returns a rejected result, not a throw, when the alg does not fit a valid key', async () => {
    const ec = await keyPair('ES256');
    const token = await rs256Token();
    const result = await verifyJwt({ token, key: ec.publicPem, now });
    expect(result).toMatchObject({ signatureValid: false, reason: expect.stringMatching(/alg/) as string });
    expect(await verifyJwt({ token, key: ec.publicJwk, now })).toMatchObject({ signatureValid: false });
    const es384 = await keyPair('ES384');
    const es256 = (await signJwt({ payload: {}, key: ec.privatePem, alg: 'ES256' })).token;
    expect(await verifyJwt({ token: es256, key: es384.publicPem, now })).toMatchObject({ signatureValid: false });
  });

  it.each([undefined, '', 5, null, ['HS256']])('rejects a missing or non-string alg (%s)', async (alg) => {
    // exp/nbf are set so that the false flags below prove the time claims are skipped on this path
    const token = `${b64url(alg === undefined ? {} : { alg })}.${b64url({ exp: 1, nbf: 9_999_999_999 })}.abc`;
    expect(await verifyJwt({ token, key: 'secret', now })).toMatchObject({
      signatureValid: false,
      expired: false,
      notYetValid: false,
      reason: expect.stringMatching(/alg/) as string,
    });
  });

  it('reports an invalid signature and expiry together', async () => {
    const { token } = await signJwt({ payload: { exp: 1_600_000_000 }, key: 'k', alg: 'HS256' });
    expect(await verifyJwt({ token, key: 'other', now })).toMatchObject({ signatureValid: false, expired: true });
  });

  it('ignores an embedded jwk header carrying the attacker key', async () => {
    const attacker = await generateKeyPair('ES256', { extractable: true });
    const trusted = await keyPair('ES256');
    const forged = await new CompactSign(encoder.encode('{"sub":"admin"}'))
      .setProtectedHeader({ alg: 'ES256', jwk: await exportJWK(attacker.publicKey) })
      .sign(attacker.privateKey);
    expect(await verifyJwt({ token: forged, key: trusted.publicPem, now })).toMatchObject({ signatureValid: false });
  });

  describe('RSA keys below 2048 bits', () => {
    async function weakKeys() {
      const pair = await crypto.subtle.generateKey(
        { name: 'RSASSA-PKCS1-v1_5', modulusLength: 1024, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
        true,
        ['sign', 'verify'],
      );
      return {
        privatePem: await exportPKCS8(pair.privateKey),
        publicPem: await exportSPKI(pair.publicKey),
        publicJwk: JSON.stringify(await exportJWK(pair.publicKey)),
      };
    }

    it('are invalid-key for sign', async () => {
      const { privatePem } = await weakKeys();
      await expect(signJwt({ payload: {}, key: privatePem, alg: 'RS256' })).rejects.toMatchObject({
        code: 'invalid-key',
      });
    });

    it('are invalid-key for verify whatever the token alg is', async () => {
      const { publicPem, publicJwk } = await weakKeys();
      const tokens = [
        await rs256Token(),
        (await signJwt({ payload: {}, key: 'k', alg: 'HS256' })).token,
        (await signJwt({ payload: {}, key: (await keyPair('ES256')).privatePem, alg: 'ES256' })).token,
      ];
      for (const token of tokens) {
        await expect(verifyJwt({ token, key: publicPem, now })).rejects.toMatchObject({ code: 'invalid-key' });
        await expect(verifyJwt({ token, key: publicJwk, now })).rejects.toMatchObject({ code: 'invalid-key' });
      }
    });
  });

  describe('RSA keys above 8192 bits', () => {
    // A committed 8200-bit test key: generating one at test time takes seconds.
    it('are invalid-key for sign, as PEM and as JWK', async () => {
      for (const key of [OVERSIZED_RSA_PRIVATE_PEM, OVERSIZED_RSA_PRIVATE_JWK]) {
        await expect(signJwt({ payload: {}, key, alg: 'RS256' })).rejects.toMatchObject({ code: 'invalid-key' });
      }
    });

    it('are invalid-key for verify, as PEM and as JWK', async () => {
      const token = await rs256Token();
      for (const key of [OVERSIZED_RSA_PUBLIC_PEM, OVERSIZED_RSA_PUBLIC_JWK]) {
        await expect(verifyJwt({ token, key, now })).rejects.toMatchObject({ code: 'invalid-key' });
      }
    });
  });

  it('rejects private keys passed to verify', async () => {
    const { privatePem, privateJwk } = await keyPair('RS256');
    const { token } = await signJwt({ payload: {}, key: privatePem, alg: 'RS256' });
    await expect(verifyJwt({ token, key: privatePem, now })).rejects.toMatchObject({ code: 'invalid-key' });
    await expect(verifyJwt({ token, key: privateJwk, now })).rejects.toMatchObject({ code: 'invalid-key' });
  });

  it('never leaks the secret or the signature in reasons and errors', async () => {
    const secret = 'super-secret-value-123';
    const { token } = await signJwt({ payload: {}, key: secret, alg: 'HS256' });
    const rsToken = await rs256Token();
    const wrong = await verifyJwt({ token, key: 'another-wrong-secret', now });
    expect(JSON.stringify(wrong)).not.toContain('another-wrong-secret');
    expect(JSON.stringify(wrong)).not.toContain(token.split('.')[2]);
    const badPem = '-----BEGIN PUBLIC KEY-----\nTOPSECRETGARBAGE';
    const error = await verifyJwt({ token: rsToken, key: badPem, now }).catch((e: unknown) => e);
    expect((error as Error).message).not.toContain('TOPSECRETGARBAGE');
    await expect(signJwt({ payload: {}, key: secret, alg: 'RS256' })).rejects.toSatisfy(
      (e: Error) => !e.message.includes(secret),
    );
  });
});

describe('sign and verify round trips', () => {
  it.each(['RS256', 'ES256', 'EdDSA', 'PS256', 'ES384', 'RS384', 'RS512'] as const)('%s with PEM keys', async (alg) => {
    const { privatePem, publicPem } = await keyPair(alg);
    const { token } = await signJwt({ payload: { sub: 'x' }, key: privatePem, alg });
    expect(decodeJwt(token).header).toMatchObject({ alg, typ: 'JWT' });
    expect(await verifyJwt({ token, key: publicPem, now })).toMatchObject({ signatureValid: true });
    const other = await keyPair(alg);
    expect(await verifyJwt({ token, key: other.publicPem, now })).toMatchObject({ signatureValid: false });
  });

  it('ES256 with JWKs', async () => {
    const { privateJwk, publicJwk } = await keyPair('ES256');
    const { token } = await signJwt({ payload: {}, key: privateJwk, alg: 'ES256' });
    expect(await verifyJwt({ token, key: publicJwk, now })).toMatchObject({ signatureValid: true });
  });

  it('HS384 and HS512 with an oct JWK', async () => {
    const jwk = JSON.stringify({ kty: 'oct', k: btoa('shared-secret-material').replaceAll('=', '') });
    for (const alg of ['HS384', 'HS512'] as const) {
      const { token } = await signJwt({ payload: {}, key: 'shared-secret-material', alg });
      expect(await verifyJwt({ token, key: jwk, now })).toMatchObject({ signatureValid: true });
    }
  });
});

describe('signJwt', () => {
  it('rejects unsupported algorithms', async () => {
    await expect(signJwt({ payload: {}, key: 'k', alg: 'none' as JwtAlg })).rejects.toMatchObject({
      code: 'unsupported-alg',
    });
  });

  it('rejects an empty HMAC secret', async () => {
    await expect(signJwt({ payload: {}, key: '', alg: 'HS256' })).rejects.toMatchObject({ code: 'invalid-key' });
  });

  it('rejects keys that do not match the algorithm', async () => {
    const ec = await keyPair('ES256');
    await expect(signJwt({ payload: {}, key: ec.privatePem, alg: 'RS256' })).rejects.toMatchObject({
      code: 'invalid-key',
    });
    await expect(signJwt({ payload: {}, key: ec.privateJwk, alg: 'RS256' })).rejects.toMatchObject({
      code: 'invalid-key',
    });
    await expect(signJwt({ payload: {}, key: 'plain secret', alg: 'RS256' })).rejects.toMatchObject({
      code: 'invalid-key',
    });
    await expect(signJwt({ payload: {}, key: ec.publicJwk, alg: 'ES256' })).rejects.toMatchObject({
      code: 'invalid-key',
    });
  });

  it('lets the alg argument win over header.alg and keeps custom header fields', async () => {
    const { token } = await signJwt({ payload: {}, key: 'k', alg: 'HS256', header: { alg: 'none', kid: 'k1' } });
    expect(decodeJwt(token).header).toEqual({ typ: 'JWT', alg: 'HS256', kid: 'k1' });
    expect(
      decodeJwt((await signJwt({ payload: {}, key: 'k', alg: 'HS256', header: { typ: 'at+jwt' } })).token).header,
    ).toMatchObject({ typ: 'at+jwt' });
  });

  it('signs the payload exactly as given, without adding iat', async () => {
    const { token } = await signJwt({ payload: { a: 1 }, key: 'k', alg: 'HS256' });
    expect(decodeJwt(token).payload).toEqual({ a: 1 });
  });
});
