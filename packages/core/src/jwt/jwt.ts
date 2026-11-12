import { CompactSign, compactVerify, importJWK, importPKCS8, importSPKI, type JWK } from 'jose';
import { base64ToUint8Array } from 'uint8array-extras';
import { ToolError } from '../errors.ts';

export type JwtAlg = 'HS256' | 'HS384' | 'HS512' | 'RS256' | 'RS384' | 'RS512' | 'ES256' | 'ES384' | 'PS256' | 'EdDSA';

export interface VerifyResult {
  signatureValid: boolean;
  expired: boolean;
  notYetValid: boolean;
  reason?: string;
}

const JWT_ALGS: readonly string[] = [
  'HS256',
  'HS384',
  'HS512',
  'RS256',
  'RS384',
  'RS512',
  'ES256',
  'ES384',
  'PS256',
  'EdDSA',
];

const encoder = new TextEncoder();
const strictDecoder = new TextDecoder('utf-8', { fatal: true });
const BASE64URL = /^[A-Za-z0-9_-]*$/;

function isJwtAlg(alg: unknown): alg is JwtAlg {
  return typeof alg === 'string' && JWT_ALGS.includes(alg);
}

function isHmac(alg: JwtAlg): boolean {
  return alg.startsWith('HS');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function decodeSegment(segment: string, what: string): Record<string, unknown> {
  if (!BASE64URL.test(segment)) {
    throw new ToolError('invalid-jwt', `The ${what} is not valid base64url.`);
  }
  try {
    const parsed: unknown = JSON.parse(strictDecoder.decode(base64ToUint8Array(segment)));
    if (!isRecord(parsed)) {
      throw new ToolError('invalid-jwt', `The ${what} must be a JSON object.`);
    }
    return parsed;
  } catch (cause) {
    if (cause instanceof ToolError) {
      throw cause;
    }
    throw new ToolError('invalid-jwt', `The ${what} is not valid base64url-encoded JSON.`, { cause });
  }
}

/**
 * Splits and base64url-decodes a JWT. It does NOT verify anything: the header and payload are
 * attacker-controlled data until `verifyJwt` has succeeded, so never trust them for decisions.
 */
export function decodeJwt(token: string): {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  signature: string;
} {
  const parts = token.trim().split('.');
  if (parts.length !== 3) {
    throw new ToolError('invalid-jwt', 'A JWT must have exactly three dot-separated parts.');
  }
  const [header, payload, signature] = parts as [string, string, string];
  return {
    header: decodeSegment(header, 'header'),
    payload: decodeSegment(payload, 'payload'),
    signature,
  };
}

function parseJwk(key: string): JWK | undefined {
  if (!key.trimStart().startsWith('{')) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(key);
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

type VerifyKey = { kind: 'secret'; secret: Uint8Array } | { kind: 'pem'; pem: string } | { kind: 'jwk'; jwk: JWK };

function classifyVerifyKey(key: string): VerifyKey {
  const trimmed = key.trim();
  if (trimmed.startsWith('-----BEGIN')) {
    // Only SPKI public keys are accepted; anything else PEM-shaped must fail loudly, never fall back to HMAC.
    if (!/^-----BEGIN PUBLIC KEY-----/.test(trimmed)) {
      throw new ToolError('invalid-key', 'Verification needs an SPKI public key ("BEGIN PUBLIC KEY") PEM.', {
        field: 'key',
      });
    }
    return { kind: 'pem', pem: trimmed };
  }
  const jwk = parseJwk(key);
  if (jwk) {
    if (typeof jwk.kty !== 'string') {
      throw new ToolError('invalid-key', 'The JWK is missing "kty".', { field: 'key' });
    }
    if (jwk.kty !== 'oct' && 'd' in jwk) {
      throw new ToolError('invalid-key', 'Verification takes a public key; this JWK contains private key material.', {
        field: 'key',
      });
    }
    return { kind: 'jwk', jwk };
  }
  return { kind: 'secret', secret: encoder.encode(key) };
}

async function toVerifyKey(key: VerifyKey, alg: JwtAlg): Promise<CryptoKey | Uint8Array> {
  try {
    switch (key.kind) {
      case 'secret':
        return key.secret;
      case 'pem':
        return await importSPKI(key.pem, alg);
      case 'jwk':
        return await importJWK(key.jwk, alg);
    }
  } catch (cause) {
    throw new ToolError('invalid-key', `The key could not be imported for ${alg}.`, { field: 'key', cause });
  }
}

function numericClaim(payload: Record<string, unknown>, name: string): number | undefined {
  const value = payload[name];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function rejected(reason: string): VerifyResult {
  return { signatureValid: false, expired: false, notYetValid: false, reason };
}

/**
 * Verifies the signature and, independently, reports time-claim status against the injected `now`.
 * The key (not the token) decides the algorithm family, which defeats RS256-to-HS256 confusion.
 */
export async function verifyJwt(input: { token: string; key: string; now: Date }): Promise<VerifyResult> {
  const token = input.token.trim();
  const { header, payload } = decodeJwt(token);
  const alg = header['alg'];
  if (!isJwtAlg(alg)) {
    return rejected('The "alg" header is missing, "none" or not a supported algorithm.');
  }

  const key = classifyVerifyKey(input.key);
  const symmetricKey = key.kind === 'secret' || (key.kind === 'jwk' && key.jwk.kty === 'oct');
  if (symmetricKey !== isHmac(alg)) {
    return rejected(`The "alg" header (${alg}) is not allowed for this kind of key.`);
  }

  const verifyKey = await toVerifyKey(key, alg);
  let signatureValid = true;
  let reason: string | undefined;
  try {
    // compactVerify, unlike jwtVerify, never looks at exp/nbf or the system clock.
    await compactVerify(token, verifyKey, { algorithms: [alg] });
  } catch (cause) {
    signatureValid = false;
    reason =
      cause instanceof Error && cause.name === 'JWSSignatureVerificationFailed'
        ? 'The signature does not match.'
        : 'The token could not be verified.';
  }

  const nowSeconds = input.now.getTime() / 1000;
  const exp = numericClaim(payload, 'exp');
  const nbf = numericClaim(payload, 'nbf');
  const result: VerifyResult = {
    signatureValid,
    expired: exp !== undefined && nowSeconds >= exp,
    notYetValid: nbf !== undefined && nowSeconds < nbf,
  };
  if (reason) {
    result.reason = reason;
  }
  return result;
}

async function toSignKey(key: string, alg: JwtAlg): Promise<CryptoKey | Uint8Array> {
  if (isHmac(alg)) {
    if (key === '') {
      throw new ToolError('invalid-key', 'The shared secret must not be empty.', { field: 'key' });
    }
    return encoder.encode(key);
  }
  try {
    if (key.trim().startsWith('-----BEGIN')) {
      return await importPKCS8(key.trim(), alg);
    }
    const jwk = parseJwk(key);
    if (jwk && 'd' in jwk) {
      return await importJWK(jwk, alg);
    }
  } catch (cause) {
    throw new ToolError('invalid-key', `The private key could not be imported for ${alg}.`, { field: 'key', cause });
  }
  throw new ToolError('invalid-key', `${alg} needs a PKCS#8 private key PEM or a private JWK.`, { field: 'key' });
}

/** Signs `payload` exactly as given (no automatic iat). The `alg` argument always overrides `header.alg`. */
export async function signJwt(input: {
  payload: Record<string, unknown>;
  key: string;
  alg: JwtAlg;
  header?: Record<string, unknown> | undefined;
}): Promise<{ token: string }> {
  if (!isJwtAlg(input.alg)) {
    throw new ToolError('unsupported-alg', 'The algorithm is not supported.', { field: 'alg' });
  }
  const signKey = await toSignKey(input.key, input.alg);
  try {
    const token = await new CompactSign(encoder.encode(JSON.stringify(input.payload)))
      .setProtectedHeader({ typ: 'JWT', ...input.header, alg: input.alg })
      .sign(signKey);
    return { token };
  } catch (cause) {
    throw new ToolError('sign-failed', 'The token could not be signed with the given key, algorithm and header.', {
      cause,
    });
  }
}
