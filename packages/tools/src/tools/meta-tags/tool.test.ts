import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { metaTagsTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('meta-tags manifest', () => {
  it('passes registry validation', () => {
    expect(() => createRegistry([tool])).not.toThrow();
  });

  it.each(cases)('%s example parses and runs', async (_id, mode) => {
    const parsed = v.parse(mode.input, mode.example);
    const result = await mode.run(parsed, createFixedDeps());
    expect(() => v.parse(mode.output, result)).not.toThrow();
  });

  it.each(cases)('%s rejects input that is not an object', (_id, mode) => {
    expect(v.safeParse(mode.input, 'not an object').success).toBe(false);
  });

  it('bounds every string and defaults the rest', () => {
    const mode = tool.modes[0];
    expect(mode).toBeDefined();
    if (!mode) return;
    expect(v.parse(mode.input, {})).toMatchObject({ title: '', type: 'website', twitterCard: 'summary_large_image' });
    const caps = { title: 200, description: 500, url: 2_000, image: 2_000, imageAlt: 200, siteName: 100, locale: 20 };
    for (const [field, cap] of [...Object.entries(caps), ['twitterSite', 50], ['twitterCreator', 50]] as const) {
      expect(v.safeParse(mode.input, { [field]: 'a'.repeat(cap) }).success, field).toBe(true);
      expect(v.safeParse(mode.input, { [field]: 'a'.repeat(cap + 1) }).success, field).toBe(false);
    }
  });

  it('puts a refused address on its field', async () => {
    const mode = tool.modes[0];
    expect(mode).toBeDefined();
    if (!mode) return;
    const input = v.parse(mode.input, { image: '/logo.png' });
    await expect(Promise.resolve().then(() => mode.run(input, createFixedDeps()))).rejects.toMatchObject({
      code: 'invalid-url',
      field: 'image',
    });
  });
});
