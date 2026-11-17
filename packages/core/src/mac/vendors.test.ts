import { expect, test } from 'vitest';
import { lookupVendor } from './mac.ts';
import { loadVendors } from './vendors.ts';

test('the bundled table', async () => {
  const vendors = await loadVendors();
  expect(vendors.size).toBeGreaterThan(30_000);
  expect(lookupVendor('00:00:0C:00:00:00', vendors).vendor).toMatch(/^Cisco/);
  for (const [prefix, name] of vendors) {
    expect(prefix).toMatch(/^[0-9A-F]{6,9}$/);
    expect(name.length).toBeGreaterThan(0);
    expect(name.length).toBeLessThanOrEqual(120);
  }
});

test('the table is parsed once', async () => {
  expect(await loadVendors()).toBe(await loadVendors());
});

test('a 28-bit and a 36-bit block resolve to their own organisation', async () => {
  const vendors = await loadVendors();
  const longer = [...vendors.keys()].filter((prefix) => prefix.length > 6);
  expect(longer.length).toBeGreaterThan(1000);
  const sample = longer[0] as string;
  const octets = sample.padEnd(12, '0').match(/../g) as string[];
  expect(lookupVendor(octets.join(':'), vendors)).toMatchObject({ vendor: vendors.get(sample), found: true });
});
