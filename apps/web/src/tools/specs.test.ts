import { registry } from '@tooly/tools';
import { describe, expect, it } from 'vitest';
import { loadBrowserMode } from '../lib/browserModes.ts';
import { SPECS } from './specs.ts';

describe('SPECS', () => {
  it("has exactly the registry's tools that have a browser mode", () => {
    const browserTools = registry.tools
      .filter((tool) => tool.modes.some((mode) => mode.runsOn === 'browser'))
      .map((tool) => tool.slug);
    expect(Object.keys(SPECS).sort()).toEqual(browserTools.sort());
  });

  it.each(Object.entries(SPECS))('loads a spec whose slug is its key (%s)', async (slug, load) => {
    expect((await load()).slug).toBe(slug);
  });

  it.each(Object.entries(SPECS))('has a worker implementation for every browser mode (%s)', async (slug, load) => {
    const spec = await load();
    for (const mode of spec.modes.filter((candidate) => candidate.runsOn === 'browser'))
      expect(await loadBrowserMode(slug, mode.id), `${slug}/${mode.id}`).toBeDefined();
  });
});
