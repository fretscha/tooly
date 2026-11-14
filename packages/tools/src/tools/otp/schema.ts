import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

// Mirrors TotpAlgorithm in core; kept here because a schema file may not import values from core.
export const ALGORITHMS = ['sha1', 'sha256', 'sha512'] as const;

// RFC 6238 test secret ("12345678901234567890"): public sample data, never a real credential.
const EXAMPLE_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

const params = {
  secret: v.pipe(v.string(), v.maxLength(256)),
  algorithm: v.optional(v.picklist(ALGORITHMS), 'sha1'),
  digits: v.optional(v.pipe(v.number(), v.integer(), v.minValue(6), v.maxValue(8)), 6),
  period: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(300)), 30),
};

// The secret and the codes are credentials, so every mode is secret with no urlFields or persistFields.
export const generateModeSpec = defineModeSpec({
  id: 'generate',
  title: 'Generate',
  input: v.object(params),
  output: v.object({ previous: v.string(), current: v.string(), next: v.string(), remainingSeconds: v.number() }),
  runsOn: 'browser',
  secret: true,
  ui: { fields: { secret: { widget: 'secret' } } },
  example: { secret: EXAMPLE_SECRET },
});

export const verifyModeSpec = defineModeSpec({
  id: 'verify',
  title: 'Verify',
  input: v.object({
    ...params,
    code: v.pipe(v.string(), v.regex(/^\d{6,8}$/)),
    window: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(10)), 1),
  }),
  output: v.object({ valid: v.boolean(), delta: v.optional(v.number()) }),
  runsOn: 'browser',
  secret: true,
  ui: { fields: { secret: { widget: 'secret' } } },
  example: { secret: EXAMPLE_SECRET, code: '123456' },
});

export const newSecretModeSpec = defineModeSpec({
  id: 'new-secret',
  title: 'New secret',
  input: v.object({}),
  output: v.object({ secret: v.string() }),
  runsOn: 'browser',
  secret: true,
  example: {},
});

export const otpSpec = defineToolSpec({
  slug: 'otp',
  name: 'One-time passwords',
  description:
    'Generate and verify time-based one-time passwords (TOTP, RFC 6238) and create a new random secret. SHA-1, SHA-256 and SHA-512; 6 to 8 digits.',
  category: 'crypto',
  keywords: ['otp', 'totp', 'one-time password', '2fa', 'two-factor', 'authenticator', 'rfc 6238', 'hotp'],
  aliases: [{ slug: 'otp-generator', mode: 'generate' }],
  modes: [generateModeSpec, verifyModeSpec, newSecretModeSpec],
});
