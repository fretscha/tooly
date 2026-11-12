import { decodeJwt, signJwt, verifyJwt } from '@tooly/core';
import * as v from 'valibot';
import { defineMode, defineTool } from '../../contract.ts';

const MAX_LENGTH = 16_384;
const token = v.pipe(v.string(), v.maxLength(MAX_LENGTH));
const key = v.pipe(v.string(), v.maxLength(MAX_LENGTH));
const record = v.record(v.string(), v.unknown());

// Generated once with signJwt (HS256, no exp) so the verify example never expires.
const EXAMPLE_SECRET = 'example-secret-do-not-use';
const EXAMPLE_TOKEN =
  'eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLTEyMyIsIm5hbWUiOiJFeGFtcGxlIFVzZXIifQ.nFTLsClnjGdSWGJ5zDFM3rD2ojg81OzsEBEfhlY3LAU';

// No urlFields or persistFields on any mode: tokens and keys must never reach the URL or localStorage.
export const jwtTool = defineTool({
  slug: 'jwt',
  name: 'JWT',
  description: 'Decode, verify and sign JSON Web Tokens in your browser. Keys never leave the page.',
  category: 'crypto',
  keywords: ['jwt', 'json web token', 'jws', 'hmac', 'rsa', 'ecdsa', 'eddsa', 'decode', 'verify', 'sign'],
  aliases: [{ slug: 'jwt-parser', mode: 'decode' }],
  modes: [
    defineMode({
      id: 'decode',
      title: 'Decode',
      input: v.object({ token }),
      output: v.object({ header: record, payload: record, signature: v.string() }),
      runsOn: 'browser',
      example: { token: EXAMPLE_TOKEN },
      run: ({ token: value }) => decodeJwt(value),
    }),
    defineMode({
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
      example: { token: EXAMPLE_TOKEN, key: EXAMPLE_SECRET },
      run: (input, deps) => verifyJwt({ ...input, now: deps.now() }),
    }),
    defineMode({
      id: 'sign',
      title: 'Sign',
      input: v.object({
        payload: record,
        key,
        alg: v.picklist(['HS256', 'HS384', 'HS512', 'RS256', 'RS384', 'RS512', 'ES256', 'ES384', 'PS256', 'EdDSA']),
        header: v.optional(record),
      }),
      output: v.object({ token: v.string() }),
      runsOn: 'browser',
      secret: true,
      example: { payload: { sub: 'user-123', name: 'Example User' }, key: EXAMPLE_SECRET, alg: 'HS256' },
      run: (input) => signJwt(input),
    }),
  ],
});
