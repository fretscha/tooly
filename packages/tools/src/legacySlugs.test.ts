import { expect, test } from 'vitest';
import { LEGACY_SLUGS, PENDING_LEGACY_SLUGS, registry } from './index.ts';

const resolves = (slug: string) => registry.resolveAlias(slug) !== undefined || registry.getTool(slug) !== undefined;

test('the ledger has 86 unique kebab-case slugs', () => {
  expect(new Set(LEGACY_SLUGS).size).toBe(86);
  for (const slug of LEGACY_SLUGS) expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
});

test('every pending slug is a legacy slug', () => {
  for (const slug of PENDING_LEGACY_SLUGS) expect(LEGACY_SLUGS).toContain(slug);
});

test.each(LEGACY_SLUGS)('%s resolves, or is pending and does not resolve', (slug) => {
  expect(resolves(slug)).toBe(!PENDING_LEGACY_SLUGS.includes(slug));
});

// 86 legacy slugs, all taken over by milestone 2A to 2F and earlier tools.
test('no legacy slug is still pending', () => {
  expect(PENDING_LEGACY_SLUGS).toHaveLength(0);
});

test('every legacy slug that milestone 2A took over is no longer pending', () => {
  const taken = [
    'json-prettify',
    'yaml-prettify',
    'json-to-toml',
    'toml-to-json',
    'toml-to-yaml',
    'yaml-to-toml',
    'json-to-xml',
    'xml-to-json',
    'xml-formatter',
    'json-to-csv',
    'sql-prettify',
    'text-diff',
    'json-diff',
    'text-to-nato-alphabet',
  ];
  for (const slug of taken) expect(PENDING_LEGACY_SLUGS).not.toContain(slug);
});

test('every legacy slug that milestone 2B took over is no longer pending, and resolves', () => {
  const taken = [
    'hash-text',
    'hmac-generator',
    'bcrypt',
    'rsa-key-pair-generator',
    'encryption',
    'otp-generator',
    'bip39-generator',
    'token-generator',
    'password-strength-analyser',
  ];
  for (const slug of taken) {
    expect(PENDING_LEGACY_SLUGS).not.toContain(slug);
    expect(resolves(slug)).toBe(true);
  }
});

test('every legacy slug that milestone 2C took over is no longer pending, and resolves', () => {
  const taken = ['ipv4-subnet-calculator', 'ipv4-range-expander', 'ipv4-address-converter', 'ipv6-ula-generator'];
  for (const slug of taken) {
    expect(PENDING_LEGACY_SLUGS).not.toContain(slug);
    expect(resolves(slug)).toBe(true);
  }
});

test('every legacy slug that the numbers tools of milestone 2D took over is no longer pending, and resolves', () => {
  for (const slug of [
    'temperature-converter',
    'percentage-calculator',
    'base-converter',
    'roman-numeral-converter',
    'math-evaluator',
  ]) {
    expect(PENDING_LEGACY_SLUGS).not.toContain(slug);
    expect(resolves(slug)).toBe(true);
  }
});

test('every legacy slug that the validate tools of milestone 2D took over is no longer pending, and resolves', () => {
  for (const slug of ['iban-validator-and-parser', 'email-normalizer', 'phone-parser-and-formatter']) {
    expect(PENDING_LEGACY_SLUGS).not.toContain(slug);
    expect(resolves(slug)).toBe(true);
  }
});

test('every legacy slug that the reference tools of milestone 2E took over is no longer pending, and resolves', () => {
  for (const slug of ['http-status-codes', 'mime-types', 'git-memo']) {
    expect(PENDING_LEGACY_SLUGS).not.toContain(slug);
    expect(resolves(slug)).toBe(true);
  }
});

test('the SVG placeholder generator slug that milestone 2E took over is no longer pending, and resolves', () => {
  expect(PENDING_LEGACY_SLUGS).not.toContain('svg-placeholder-generator');
  expect(resolves('svg-placeholder-generator')).toBe(true);
});

test('the QR code generator slugs that milestone 2E took over are no longer pending, and resolve', () => {
  for (const slug of ['qrcode-generator', 'wifi-qrcode-generator']) {
    expect(PENDING_LEGACY_SLUGS).not.toContain(slug);
    expect(resolves(slug)).toBe(true);
  }
});

test('the chmod and docker run slugs that milestone 2E took over are no longer pending, and resolve', () => {
  for (const slug of ['chmod-calculator', 'docker-run-to-docker-compose-converter']) {
    expect(PENDING_LEGACY_SLUGS).not.toContain(slug);
    expect(resolves(slug)).toBe(true);
  }
});

test('the colour converter slug that milestone 2E took over is no longer pending, and resolves', () => {
  expect(PENDING_LEGACY_SLUGS).not.toContain('color-converter');
  expect(resolves('color-converter')).toBe(true);
});

test('the Markdown and meta tag slugs that milestone 2E took over are no longer pending, and resolve', () => {
  for (const slug of ['markdown-to-html', 'og-meta-generator']) {
    expect(PENDING_LEGACY_SLUGS).not.toContain(slug);
    expect(resolves(slug)).toBe(true);
  }
});

test('the key code and device information slugs that milestone 2E took over are no longer pending, and resolve', () => {
  for (const slug of ['keycode-info', 'device-information']) {
    expect(PENDING_LEGACY_SLUGS).not.toContain(slug);
    expect(resolves(slug)).toBe(true);
  }
});

test('the emoji picker slug that milestone 2E took over is no longer pending, and resolves', () => {
  expect(PENDING_LEGACY_SLUGS).not.toContain('emoji-picker');
  expect(resolves('emoji-picker')).toBe(true);
});

test('the benchmark builder slug that milestone 2E took over is no longer pending, and resolves', () => {
  expect(PENDING_LEGACY_SLUGS).not.toContain('benchmark-builder');
  expect(resolves('benchmark-builder')).toBe(true);
});

test('the HTML WYSIWYG editor slug that milestone 2E took over is no longer pending, and resolves', () => {
  expect(PENDING_LEGACY_SLUGS).not.toContain('html-wysiwyg-editor');
  expect(resolves('html-wysiwyg-editor')).toBe(true);
});

test('the camera recorder slug that milestone 2E took over is no longer pending, and resolves', () => {
  expect(PENDING_LEGACY_SLUGS).not.toContain('camera-recorder');
  expect(resolves('camera-recorder')).toBe(true);
});

test('the PDF signature checker slug that milestone 2F took over is no longer pending, and resolves to check', () => {
  expect(PENDING_LEGACY_SLUGS).not.toContain('pdf-signature-checker');
  const alias = registry.resolveAlias('pdf-signature-checker');
  expect(alias?.tool.slug).toBe('pdf-signature');
  expect(alias?.mode.id).toBe('check');
});
