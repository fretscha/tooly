import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { createFixedDeps } from '../../testing.ts';
import { createRegistry } from '../../registry.ts';
import { macTool as tool } from './tool.ts';

const cases = tool.modes.map((mode) => [mode.id, mode] as const);

describe('mac manifest', () => {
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
});

describe('mac modes', () => {
  const run = (id: string, input: unknown) => {
    const mode = tool.modes.find((m) => m.id === id);
    if (!mode) throw new Error(`missing mode ${id}`);
    return mode.run(v.parse(mode.input, input), createFixedDeps());
  };

  it('generate fills the defaults', async () => {
    const { addresses } = (await run('generate', {})) as { addresses: string[] };
    expect(addresses).toHaveLength(1);
    expect(addresses[0]).toMatch(/^[0-9A-F]{2}(:[0-9A-F]{2}){5}$/);
  });

  it('generate keeps a prefix', async () => {
    const { addresses } = (await run('generate', { count: 5, prefix: '00-1a-2b', separator: 'hyphen' })) as {
      addresses: string[];
    };
    expect(addresses).toHaveLength(5);
    for (const address of addresses) expect(address).toMatch(/^00-1A-2B(-[0-9A-F]{2}){3}$/);
  });

  it('generate is bounded', () => {
    const mode = tool.modes.find((m) => m.id === 'generate');
    if (!mode) throw new Error('missing generate mode');
    for (const input of [{ count: 0 }, { count: 101 }, { count: 1.5 }, { prefix: 'a'.repeat(18) }, { separator: 'x' }])
      expect(v.safeParse(mode.input, input).success).toBe(false);
  });

  it('lookup finds a vendor in the bundled table', async () => {
    expect(await run('lookup', { address: '00:00:0c:12:34:56' })).toMatchObject({
      prefix: '00:00:0C',
      found: true,
      vendor: expect.stringMatching(/^Cisco/) as string,
    });
  });

  it('lookup reports a bad address as invalid-mac', async () => {
    await expect(run('lookup', { address: 'nope' })).rejects.toMatchObject({ code: 'invalid-mac', field: 'address' });
  });

  it('the old slugs are aliases of the matching mode', () => {
    expect(createRegistry([tool]).resolveAlias('mac-address-generator')?.mode.id).toBe('generate');
    expect(createRegistry([tool]).resolveAlias('mac-address-lookup')?.mode.id).toBe('lookup');
  });
});
