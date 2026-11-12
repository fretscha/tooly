import { registry } from '@tooly/tools';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from './config.ts';
import { modeTitle } from './i18n.ts';
import { aliasPages, aliasTarget, isServerOnly, isToolVisible, toSearchEntry, toolsByCategory } from './catalog.ts';

function tool(slug: string) {
  const found = registry.getTool(slug);
  if (!found) throw new Error(`registry has no tool ${slug}`);
  return found;
}

describe('aliasTarget', () => {
  it('matches the server redirect shape', () => {
    expect(aliasTarget('', { tool: 'format', mode: 'convert', params: { from: 'json', to: 'yaml' } })).toBe(
      '/format?mode=convert&from=json&to=yaml',
    );
    expect(aliasTarget('/tools', { tool: 'jwt', mode: 'decode', params: {} })).toBe('/tools/jwt?mode=decode');
  });

  it('encodes parameter values', () => {
    expect(aliasTarget('', { tool: 'x', mode: 'm', params: { q: 'a&b=c' } })).toBe('/x?mode=m&q=a%26b%3Dc');
  });
});

describe('aliasPages', () => {
  it('lists every alias of the registry once', () => {
    const pages = aliasPages(registry.tools);
    const expected = registry.tools.flatMap((t) => t.aliases.map((a) => a.slug));
    expect(pages.map((p) => p.slug).sort()).toEqual([...expected].sort());
    expect(pages.find((p) => p.slug === 'json-to-yaml-converter')).toEqual({
      slug: 'json-to-yaml-converter',
      tool: 'format',
      mode: 'convert',
      params: { from: 'json', to: 'yaml' },
    });
  });
});

describe('server-only tools and runtime visibility', () => {
  const dns = { slug: 'dns-lookup', serverOnly: true };
  const codec = { slug: 'codec', serverOnly: false };

  it('detects tools whose every mode runs on the server', () => {
    expect(isServerOnly(tool('dns-lookup'))).toBe(true);
    expect(isServerOnly(tool('codec'))).toBe(false);
  });

  it('hides server-only tools unless server tools are on', () => {
    expect(isToolVisible(dns, DEFAULT_CONFIG)).toBe(false);
    expect(isToolVisible(dns, { ...DEFAULT_CONFIG, serverTools: true })).toBe(true);
    expect(isToolVisible(codec, DEFAULT_CONFIG)).toBe(true);
  });

  it('hides disabled tools', () => {
    expect(isToolVisible(codec, { ...DEFAULT_CONFIG, toolsDisabled: ['codec'] })).toBe(false);
    expect(isToolVisible(dns, { ...DEFAULT_CONFIG, serverTools: true, toolsDisabled: ['dns-lookup'] })).toBe(false);
  });
});

describe('toSearchEntry', () => {
  it('collects searchable text from the manifest', () => {
    const entry = toSearchEntry(tool('codec'), { name: 'Codec', description: 'D', category: 'Encode' });
    expect(entry).toMatchObject({
      slug: 'codec',
      name: 'Codec',
      description: 'D',
      category: 'Encode',
      modes: ['Encode', 'Decode'],
      serverOnly: false,
    });
    expect(entry.aliases).toContain('base64-string-converter');
    expect(entry.keywords).toContain('base64');
  });

  it('uses localized mode titles when given', () => {
    const entry = toSearchEntry(tool('codec'), {
      name: 'Codec',
      description: 'D',
      category: 'Kodierung',
      modes: ['Kodieren', 'Dekodieren'],
    });
    expect(entry.modes).toEqual(['Kodieren', 'Dekodieren']);
  });
});

describe('modeTitle', () => {
  it('returns the German mode title from the messages and falls back to the manifest', () => {
    expect(modeTitle(tool('file-base64'), { id: 'encode', title: 'x' }, 'de')).toBe('Datei zu Base64');
    expect(modeTitle(tool('jwt'), { id: 'verify', title: 'x' }, 'en')).toBe('Verify');
    expect(modeTitle(tool('jwt'), { id: 'no-such-mode', title: 'Fallback' }, 'de')).toBe('Fallback');
  });
});

describe('toolsByCategory', () => {
  it('groups tools in a stable category order and sorts tools by name', () => {
    // Only the reference tools: a tool added later (or one just made by `pnpm new-tool`) must not break this test.
    const reference = ['codec', 'dns-lookup', 'file-base64', 'format', 'id', 'jwt'];
    const tools = registry.tools.filter((tool) => reference.includes(tool.slug));
    const groups = toolsByCategory(tools, (tool) => tool.name);
    const categories = groups.map((g) => g.category);
    expect(categories).toEqual(['data-formats', 'encode', 'crypto', 'ids', 'network']);
    expect(groups.find((g) => g.category === 'encode')?.tools.map((t) => t.slug)).toEqual(['codec', 'file-base64']);
  });
});
