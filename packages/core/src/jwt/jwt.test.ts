import { CompactSign, exportJWK, exportPKCS8, exportSPKI, generateKeyPair } from 'jose';
import { describe, expect, it } from 'vitest';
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
