import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

// Mirror BCRYPT_MIN_COST and BCRYPT_MAX_COST in core; kept here so the schema carries no runtime code of core. The
// tool test compares both pairs.
export const COST_MIN = 4;
export const COST_MAX = 14;

const password = v.pipe(v.string(), v.maxLength(256));

// The password is a credential and so is the hash, so no urlFields or persistFields for either mode. The form runs on
// a button, as every secret mode does.
export const hashModeSpec = defineModeSpec({
  id: 'hash',
  title: 'Hash',
  input: v.object({
    password,
    cost: v.optional(v.pipe(v.number(), v.integer(), v.minValue(COST_MIN), v.maxValue(COST_MAX)), 10),
  }),
  output: v.object({ hash: v.string() }),
  runsOn: 'browser',
  heavy: true,
  secret: true,
  ui: { fields: { password: { widget: 'secret' } } },
  example: { password: 'correct horse', cost: 10 },
});

export const verifyModeSpec = defineModeSpec({
  id: 'verify',
  title: 'Verify',
  input: v.object({ password, hash: v.pipe(v.string(), v.maxLength(100)) }),
  output: v.object({ matches: v.boolean() }),
  runsOn: 'browser',
  heavy: true,
  secret: true,
  ui: { fields: { password: { widget: 'secret' } } },
  example: { password: 'correct horse', hash: '$2y$04$cAWqg/SwxXzTDo/eUR.9f.6JbkB3QSb4bYGNhD35kDj17iaIJWrHC' },
});

export const passwordHashSpec = defineToolSpec({
  slug: 'password-hash',
  name: 'Password hashing (bcrypt)',
  description:
    'Hash a password with bcrypt or check a password against a bcrypt hash. Passwords are used as UTF-8, at most 72 bytes.',
  category: 'crypto',
  keywords: ['bcrypt', 'password', 'hash', 'verify', 'compare', 'salt', 'cost'],
  aliases: [{ slug: 'bcrypt', mode: 'hash' }],
  modes: [hashModeSpec, verifyModeSpec],
});
