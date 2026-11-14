import { Secret, TOTP } from 'otpauth';
import { ToolError } from '../errors.ts';

export type TotpAlgorithm = 'sha1' | 'sha256' | 'sha512';

export interface TotpParams {
  secret: string;
  algorithm: TotpAlgorithm;
  digits: number;
  period: number;
}

/** What TOTP needs from its environment; the same shape as IdSource, kept local so the tools stay independent. */
export interface TotpDeps {
  now(): Date;
  randomBytes(length: number): Uint8Array;
}

const BASE32 = /^[A-Za-z2-7]+$/;
const SECRET_BYTES = 20;

/**
 * Authenticator apps show secrets in groups, lower case and sometimes padded, so those are tolerated. The alphabet is
 * checked here, not by the library, so that the error never quotes the secret.
 */
function readSecret(text: string): Secret {
  const stripped = text.replaceAll(/[\s=]/g, '');
  // Checked before case folding: toUpperCase turns 'ß' into 'SS' and 'ſ' into 'S', which would pass as base32.
  const secret = BASE32.test(stripped) ? Secret.fromBase32(stripped.toUpperCase()) : undefined;
  if (secret === undefined || secret.bytes.length === 0) {
    throw new ToolError('invalid-secret', 'The secret must be base32 text (letters A to Z and digits 2 to 7).', {
      field: 'secret',
    });
  }
  return secret;
}

// The clock is always passed in: the library falls back to Date.now() when it gets no timestamp.
function totpFor(params: TotpParams): TOTP {
  return new TOTP({
    secret: readSecret(params.secret),
    algorithm: params.algorithm.toUpperCase(),
    digits: params.digits,
    period: params.period,
  });
}

export function totpCodes(
  input: TotpParams,
  deps: Pick<TotpDeps, 'now'>,
): { previous: string; current: string; next: string; remainingSeconds: number } {
  const totp = totpFor(input);
  const timestamp = deps.now().getTime();
  const step = input.period * 1000;
  return {
    previous: totp.generate({ timestamp: timestamp - step }),
    current: totp.generate({ timestamp }),
    next: totp.generate({ timestamp: timestamp + step }),
    remainingSeconds: Math.ceil(TOTP.remaining({ period: input.period, timestamp }) / 1000),
  };
}

export function verifyTotp(
  input: TotpParams & { code: string; window: number },
  deps: Pick<TotpDeps, 'now'>,
): { valid: boolean; delta?: number } {
  // The library compares each candidate with a timing-safe string comparison and rejects a code of the wrong length
  // or with non-digits before any HMAC is computed.
  const delta = totpFor(input).validate({
    token: input.code,
    timestamp: deps.now().getTime(),
    window: input.window,
  });
  return delta === null ? { valid: false } : { valid: true, delta };
}

export function newTotpSecret(deps: Pick<TotpDeps, 'randomBytes'>): { secret: string } {
  // Copy into a fresh buffer: the Secret keeps the buffer it is given, and a source may hand out a view of a pool.
  const bytes = Uint8Array.from(deps.randomBytes(SECRET_BYTES));
  return { secret: new Secret({ buffer: bytes.buffer }).base32 };
}
