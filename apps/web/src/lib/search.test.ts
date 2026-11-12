import { registry } from '@tooly/tools';
import { describe, expect, it } from 'vitest';
import { toSearchEntry } from './catalog.ts';
import { MAX_QUERY_LENGTH, MAX_RESULTS, createSearch, type SearchEntry } from './search.ts';

// Manifest text stands in for the localized strings the build passes.
const entriesFromRegistry = registry.tools.map((tool) =>
  toSearchEntry(tool, { name: tool.name, description: tool.description, category: tool.category }),
);

describe('createSearch over the registry', () => {
  const search = createSearch(entriesFromRegistry);

  it('ranks Format Studio first for "json"', () => {
    expect(search('json')[0]?.slug).toBe('format');
  });

  it('finds the id tool for "uuid"', () => {
    expect(search('uuid').map((e) => e.slug)).toContain('id');
  });

  it('finds the new tool for a legacy slug', () => {
    expect(search('base64-string-converter')[0]?.slug).toBe('codec');
  });

  it('matches mode titles and is case-insensitive', () => {
    expect(search('LOOKUP')[0]?.slug).toBe('dns-lookup');
  });

  it('returns nothing for empty or whitespace queries', () => {
    expect(search('')).toEqual([]);
    expect(search('   \t ')).toEqual([]);
  });
});

describe('createSearch limits', () => {
  const many: SearchEntry[] = Array.from({ length: 50 }, (_, i) => ({
    slug: `tool-${String(i)}`,
    name: `Tool ${String(i)}`,
    description: 'shared words',
    category: 'text',
    keywords: ['shared'],
    modes: [],
    aliases: [],
    serverOnly: false,
  }));

  it('caps results', () => {
    expect(createSearch(many)('shared')).toHaveLength(MAX_RESULTS);
  });

  it('truncates very long queries instead of failing', () => {
    const search = createSearch(entriesFromRegistry);
    const long = `json${' '.repeat(MAX_QUERY_LENGTH)}${'x'.repeat(5000)}`;
    expect(search(long)[0]?.slug).toBe('format');
  });
});
