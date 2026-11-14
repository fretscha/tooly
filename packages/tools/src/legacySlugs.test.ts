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

// 86 legacy slugs, 26 of them taken over by milestone 2A and earlier tools. Raise or lower this when a batch lands.
test('57 legacy slugs are still pending', () => {
  expect(PENDING_LEGACY_SLUGS).toHaveLength(57);
  expect(new Set(PENDING_LEGACY_SLUGS).size).toBe(57);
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
