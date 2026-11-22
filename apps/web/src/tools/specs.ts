import type { ToolSpec } from '@tooly/tools/contract';

/**
 * Specs (schemas and metadata, no implementation) of the tools with a browser mode, one lazy chunk each. The main
 * thread validates with these; only the worker (lib/browserModes.ts) loads the implementations and their libraries.
 * Server-only tools are absent: their UIs work from build-time metadata.
 */
export const SPECS: Record<string, () => Promise<ToolSpec>> = {
  'ascii-art': () => import('@tooly/tools/specs/ascii-art').then((m) => m.asciiArtSpec),
  base: () => import('@tooly/tools/specs/base').then((m) => m.baseSpec),
  'basic-auth': () => import('@tooly/tools/specs/basic-auth').then((m) => m.basicAuthSpec),
  bip39: () => import('@tooly/tools/specs/bip39').then((m) => m.bip39Spec),
  codec: () => import('@tooly/tools/specs/codec').then((m) => m.codecSpec),
  cron: () => import('@tooly/tools/specs/cron').then((m) => m.cronSpec),
  'date-time': () => import('@tooly/tools/specs/date-time').then((m) => m.dateTimeSpec),
  diff: () => import('@tooly/tools/specs/diff').then((m) => m.diffSpec),
  'email-normalize': () => import('@tooly/tools/specs/email-normalize').then((m) => m.emailNormalizeSpec),
  encrypt: () => import('@tooly/tools/specs/encrypt').then((m) => m.encryptSpec),
  eta: () => import('@tooly/tools/specs/eta').then((m) => m.etaSpec),
  'file-base64': () => import('@tooly/tools/specs/file-base64').then((m) => m.fileBase64Spec),
  format: () => import('@tooly/tools/specs/format').then((m) => m.formatSpec),
  hash: () => import('@tooly/tools/specs/hash').then((m) => m.hashSpec),
  iban: () => import('@tooly/tools/specs/iban').then((m) => m.ibanSpec),
  id: () => import('@tooly/tools/specs/id').then((m) => m.idSpec),
  ip: () => import('@tooly/tools/specs/ip').then((m) => m.ipSpec),
  jwt: () => import('@tooly/tools/specs/jwt').then((m) => m.jwtSpec),
  'key-pair': () => import('@tooly/tools/specs/key-pair').then((m) => m.keyPairSpec),
  lines: () => import('@tooly/tools/specs/lines').then((m) => m.linesSpec),
  lorem: () => import('@tooly/tools/specs/lorem').then((m) => m.loremSpec),
  mac: () => import('@tooly/tools/specs/mac').then((m) => m.macSpec),
  math: () => import('@tooly/tools/specs/math').then((m) => m.mathSpec),
  otp: () => import('@tooly/tools/specs/otp').then((m) => m.otpSpec),
  'password-hash': () => import('@tooly/tools/specs/password-hash').then((m) => m.passwordHashSpec),
  'password-strength': () => import('@tooly/tools/specs/password-strength').then((m) => m.passwordStrengthSpec),
  phone: () => import('@tooly/tools/specs/phone').then((m) => m.phoneSpec),
  'random-port': () => import('@tooly/tools/specs/random-port').then((m) => m.randomPortSpec),
  regex: () => import('@tooly/tools/specs/regex').then((m) => m.regexSpec),
  roman: () => import('@tooly/tools/specs/roman').then((m) => m.romanSpec),
  safelink: () => import('@tooly/tools/specs/safelink').then((m) => m.safelinkSpec),
  'sql-format': () => import('@tooly/tools/specs/sql-format').then((m) => m.sqlFormatSpec),
  stopwatch: () => import('@tooly/tools/specs/stopwatch').then((m) => m.stopwatchSpec),
  'text-stats': () => import('@tooly/tools/specs/text-stats').then((m) => m.textStatsSpec),
  'text-transform': () => import('@tooly/tools/specs/text-transform').then((m) => m.textTransformSpec),
  token: () => import('@tooly/tools/specs/token').then((m) => m.tokenSpec),
  units: () => import('@tooly/tools/specs/units').then((m) => m.unitsSpec),
  url: () => import('@tooly/tools/specs/url').then((m) => m.urlSpec),
  'user-agent': () => import('@tooly/tools/specs/user-agent').then((m) => m.userAgentSpec),
};
