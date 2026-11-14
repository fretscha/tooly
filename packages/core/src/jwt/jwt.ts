import { CompactSign, compactVerify, importJWK, importPKCS8, importSPKI, type JWK } from 'jose';
import { base64ToUint8Array } from 'uint8array-extras';
import { ToolError } from '../errors.ts';

export interface VerifyResult {
  signatureValid: boolean;
  expired: boolean;
  notYetValid: boolean;
  reason?: string;
}

export const JWT_ALGS = [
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
] as const;
export type JwtAlg = (typeof JWT_ALGS)[number];

const encoder = new TextEncoder();
const strictDecoder = new TextDecoder('utf-8', { fatal: true });
const BASE64URL = /^[A-Za-z0-9_-]*$/;
// Real headers and claims nest a few levels. Printed with indentation (CLI, web view) each level adds indentation to
// every line inside it, so an unbounded depth turns a 5 kB token into megabytes of output; 64 keeps it linear.
const MAX_SEGMENT_DEPTH = 64;

/** Deepest object/array nesting in JSON text, counted without parsing (brackets inside strings are skipped). */
function jsonDepth(text: string): number {
  let depth = 0;
  let deepest = 0;
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (inString) {
      if (c === 0x5c) i++;
      else if (c === 0x22) inString = false;
    } else if (c === 0x22) {
      inString = true;
    } else if (c === 0x5b || c === 0x7b) {
      depth++;
      deepest = Math.max(deepest, depth);
    } else if (c === 0x5d || c === 0x7d) {
      depth--;
    }
  }
  return deepest;
}

function tooDeep(what: string): ToolError {
  return new ToolError('invalid-jwt', `The ${what} is nested more than ${String(MAX_SEGMENT_DEPTH)} levels deep.`);
}

function isJwtAlg(alg: unknown): alg is JwtAlg {
  return typeof alg === 'string' && (JWT_ALGS as readonly string[]).includes(alg);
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
    const text = strictDecoder.decode(base64ToUint8Array(segment));
    if (jsonDepth(text) > MAX_SEGMENT_DEPTH) {
      throw tooDeep(what);
    }
    const parsed: unknown = JSON.parse(text);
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

type KeyMaterial = CryptoKey | Uint8Array;
const MIN_RSA_BITS = 2048;
// RSA work runs uninterruptibly in the libuv pool and its cost grows steeply with the modulus.
const MAX_RSA_BITS = 8192;

// The key must be judged without looking at the token: otherwise an attacker-chosen alg would decide whether an
// unusable key is an error or a quiet "invalid". Trial imports with one representative alg per key type do that.
const PEM_PROBES: readonly JwtAlg[] = ['RS256', 'ES256', 'ES384', 'EdDSA'];
const JWK_PROBES: Record<string, readonly JwtAlg[]> = {
  RSA: ['RS256'],
  EC: ['ES256', 'ES384'],
  OKP: ['EdDSA'],
  oct: ['HS256'],
};

async function importFor(key: VerifyKey, alg: JwtAlg): Promise<KeyMaterial | undefined> {
  try {
    switch (key.kind) {
      case 'secret':
        return key.secret;
      case 'pem':
        return await importSPKI(key.pem, alg);
      case 'jwk': {
        // Our own alg check is authoritative; a stray "alg" member must not change the outcome.
        const jwk = { ...key.jwk };
        delete jwk.alg;
        return await importJWK(jwk, alg);
      }
    }
  } catch {
    return undefined;
  }
}

function probesFor(key: VerifyKey): readonly JwtAlg[] {
  if (key.kind === 'pem') {
    return PEM_PROBES;
  }
  if (key.kind === 'jwk') {
    // hasOwn: a kty such as "constructor" must not resolve to an Object.prototype member.
    const kty: string = key.jwk.kty ?? '';
    return Object.hasOwn(JWK_PROBES, kty) ? (JWK_PROBES[kty] ?? []) : [];
  }
  return ['HS256'];
}

async function assertUsableKey(key: VerifyKey): Promise<void> {
  const probes = probesFor(key);
  for (const alg of probes) {
    const imported = await importFor(key, alg);
    if (imported) {
      assertRsaStrength(imported);
      return;
    }
  }
  throw new ToolError('invalid-key', 'The key is not a usable public key, JWK or shared secret.', { field: 'key' });
}

function numericClaim(payload: Record<string, unknown>, name: string): number | undefined {
  const value = payload[name];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function timeStatus(payload: Record<string, unknown>, now: Date): { expired: boolean; notYetValid: boolean } {
  const nowSeconds = now.getTime() / 1000;
  const exp = numericClaim(payload, 'exp');
  const nbf = numericClaim(payload, 'nbf');
  return { expired: exp !== undefined && nowSeconds >= exp, notYetValid: nbf !== undefined && nowSeconds < nbf };
}

// Checked on the imported key (not the token's alg) so the verdict cannot be steered by token content.
function assertRsaStrength(key: KeyMaterial): void {
  if (key instanceof Uint8Array) {
    return;
  }
  const { modulusLength } = key.algorithm as { modulusLength?: number };
  if (modulusLength !== undefined && modulusLength < MIN_RSA_BITS) {
    throw new ToolError('invalid-key', 'RSA keys must be 2048 bits or larger.', { field: 'key' });
  }
  if (modulusLength !== undefined && modulusLength > MAX_RSA_BITS) {
    throw new ToolError('invalid-key', 'RSA keys must be 8192 bits or smaller.', { field: 'key' });
  }
}

/**
 * Verifies the signature and, independently, reports time-claim status against the injected `now`.
 * The key (not the token) decides the algorithm family, which defeats RS256-to-HS256 confusion.
 */
export async function verifyJwt(input: { token: string; key: string; now: Date }): Promise<VerifyResult> {
  const token = input.token.trim();
  const { header, payload } = decodeJwt(token);
  const key = classifyVerifyKey(input.key);
  await assertUsableKey(key);

  const alg = header['alg'];
  if (!isJwtAlg(alg)) {
    return {
      signatureValid: false,
      expired: false,
      notYetValid: false,
      reason: 'The "alg" header is missing, "none" or not a supported algorithm.',
    };
  }
  const time = timeStatus(payload, input.now);
  const symmetricKey = key.kind === 'secret' || (key.kind === 'jwk' && key.jwk.kty === 'oct');
  const verifyKey = symmetricKey === isHmac(alg) ? await importFor(key, alg) : undefined;
  if (!verifyKey) {
    return { signatureValid: false, ...time, reason: `The "alg" header (${alg}) cannot be used with this key.` };
  }

  try {
    // compactVerify, unlike jwtVerify, never looks at exp/nbf or the system clock.
    await compactVerify(token, verifyKey, { algorithms: [alg] });
  } catch (cause) {
    const mismatch = cause instanceof Error && cause.name === 'JWSSignatureVerificationFailed';
    return {
      signatureValid: false,
      ...time,
      reason: mismatch ? 'The signature does not match.' : 'The token could not be verified.',
    };
  }
  return { signatureValid: true, ...time };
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

/** Serialises `value`, refusing nesting over the cap; a stack overflow while serialising is the same condition. */
function assertShallow(value: Record<string, unknown>, what: string): string {
  let text: string;
  try {
    text = JSON.stringify(value);
  } catch (cause) {
    if (cause instanceof RangeError) {
      throw tooDeep(what);
    }
    throw new ToolError('sign-failed', 'The token could not be signed with the given key, algorithm and header.', {
      cause,
    });
  }
  if (jsonDepth(text) > MAX_SEGMENT_DEPTH) {
    throw tooDeep(what);
  }
  return text;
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
  assertRsaStrength(signKey);
  // The same cap the decode path applies, so every token this tool signs is one it can decode and print.
  const header = { typ: 'JWT', ...input.header, alg: input.alg };
  assertShallow(header, 'header');
  const payload = assertShallow(input.payload, 'payload');
  try {
    const token = await new CompactSign(encoder.encode(payload)).setProtectedHeader(header).sign(signKey);
    return { token };
  } catch (cause) {
    throw new ToolError('sign-failed', 'The token could not be signed with the given key, algorithm and header.', {
      cause,
    });
  }
}
