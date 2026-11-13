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
