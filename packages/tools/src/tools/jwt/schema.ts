import type { JwtAlg } from '@tooly/core';
import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

// Kept here rather than imported from core so the schema carries no runtime code of core (and jose with it). Keyed
// by core's JwtAlg type, so the compiler flags an algorithm missing here or unknown to core.
const ALGS: Record<JwtAlg, true> = {
  HS256: true,
  HS384: true,
  HS512: true,
  RS256: true,
  RS384: true,
  RS512: true,
  ES256: true,
  ES384: true,
  PS256: true,
  EdDSA: true,
};
const JWT_ALGS = Object.keys(ALGS) as JwtAlg[];

const MAX_LENGTH = 16_384;
const token = v.pipe(v.string(), v.maxLength(MAX_LENGTH));
const key = v.pipe(v.string(), v.maxLength(MAX_LENGTH));
const record = v.record(v.string(), v.unknown());

// Generated once with signJwt (HS256, no exp) so the verify example never expires.
const EXAMPLE_SECRET = 'example-secret-do-not-use';
const EXAMPLE_TOKEN =
  'eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLTEyMyIsIm5hbWUiOiJFeGFtcGxlIFVzZXIifQ.nFTLsClnjGdSWGJ5zDFM3rD2ojg81OzsEBEfhlY3LAU';

// Every mode is secret, so none declares urlFields or persistFields: tokens and keys must never reach the URL or
// localStorage.
export const decodeModeSpec = defineModeSpec({
  id: 'decode',
  title: 'Decode',
  input: v.object({ token }),
  output: v.object({ header: record, payload: record, signature: v.string() }),
  runsOn: 'browser',
  // A JWT is usually a live bearer credential, even when it is only being read.
  secret: true,
  example: { token: EXAMPLE_TOKEN },
});

export const verifyModeSpec = defineModeSpec({
  id: 'verify',
  title: 'Verify',
  input: v.object({ token, key }),
  output: v.object({
    signatureValid: v.boolean(),
    expired: v.boolean(),
    notYetValid: v.boolean(),
    reason: v.optional(v.string()),
  }),
  runsOn: 'browser',
  // The verification key can be an HMAC secret.
  secret: true,
  example: { token: EXAMPLE_TOKEN, key: EXAMPLE_SECRET },
});

export const signModeSpec = defineModeSpec({
  id: 'sign',
  title: 'Sign',
  input: v.object({
    payload: record,
    key,
    alg: v.picklist(JWT_ALGS),
    header: v.optional(record),
  }),
  output: v.object({ token: v.string() }),
  runsOn: 'browser',
  secret: true,
  example: { payload: { sub: 'user-123', name: 'Example User' }, key: EXAMPLE_SECRET, alg: 'HS256' },
});

export const jwtSpec = defineToolSpec({
  slug: 'jwt',
  name: 'JWT',
  description: 'Decode, verify and sign JSON Web Tokens.',
  category: 'crypto',
  keywords: ['jwt', 'json web token', 'jws', 'hmac', 'rsa', 'ecdsa', 'eddsa', 'decode', 'verify', 'sign'],
  aliases: [{ slug: 'jwt-parser', mode: 'decode' }],
  modes: [decodeModeSpec, verifyModeSpec, signModeSpec],
});
