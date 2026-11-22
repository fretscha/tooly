import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, test } from 'vitest';

/** The releases whose behaviour the two bounds in markdown.ts were measured against. */
const AUDITED = { micromark: '4.0.3', 'micromark-extension-gfm': '3.0.0' } as const;

/**
 * The packages the bounds also rely on, which the two above declare with `^` ranges: a lockfile refresh can move
 * them without touching AUDITED. Each is resolved from the package that depends on it.
 */
const AUDITED_TRANSITIVE = [
  { name: 'micromark-core-commonmark', via: 'micromark', version: '2.0.4' },
  { name: 'micromark-util-sanitize-uri', via: 'micromark', version: '2.0.1' },
  { name: 'micromark-util-subtokenize', via: 'micromark', version: '2.1.0' },
  { name: 'micromark-extension-gfm-table', via: 'micromark-extension-gfm', version: '2.1.2' },
  { name: 'micromark-extension-gfm-footnote', via: 'micromark-extension-gfm', version: '2.1.0' },
] as const;

// The exports map of these packages hides their package.json, so walk up from the entry point to it.
function installedVersion(name: string, via?: string): string {
  const viaEntry = via === undefined ? undefined : createRequire(import.meta.url).resolve(via);
  const resolver = viaEntry === undefined ? createRequire(import.meta.url) : createRequire(viaEntry);
  let directory = dirname(resolver.resolve(name));
  while (
    !existsSync(join(directory, 'package.json')) ||
    (JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')) as { name: string }).name !== name
  ) {
    const parent = dirname(directory);
    if (parent === directory) throw new Error(`no package.json of ${name} above its entry point`);
    directory = parent;
  }
  return (JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')) as { version: string }).version;
}

describe('micromark', () => {
  // The reference bound reads the `definition` tokens of micromark's own event list and trusts that parsing is linear
  // in time and memory for every input; the table bound trusts how GFM pads rows. The tests pin the cases found so
  // far, not unknown ones, so a new release could pass them and still be unsafe. A bump therefore needs, before
  // AUDITED changes: the `definition` token name and span re-checked (the tests of longestDefinitionOf), the parse-only
  // measurement re-run on every shape (events, time and old-generation use at 256 and 64 MB), the sweep at both bounds,
  // and the pool's "markdown on the real registry" tests. Dependabot proposes both packages in pull requests of their
  // own for this reason (.github/dependabot.yml).
  test.each(Object.entries(AUDITED))('%s is exactly the audited release', (name, audited) => {
    const installed = installedVersion(name);
    expect(
      installed,
      `${name} ${installed} is installed, but the Markdown bounds were measured against ${audited}. Re-measure the ` +
        'bounds (the token name and span, the parse-only memory and the sweep at both bounds) before upgrading, then ' +
        'update AUDITED.',
    ).toBe(audited);
  });

  test.each(AUDITED_TRANSITIVE)(
    '$name (a dependency of $via) is exactly the audited release',
    ({ name, via, version }) => {
      const installed = installedVersion(name, via);
      expect(
        installed,
        `${name} ${installed} is installed, but the Markdown bounds were measured against ${version}. Re-measure the ` +
          'bounds (the token name and span, the parse-only memory and the sweep at both bounds) before upgrading, then ' +
          'update AUDITED_TRANSITIVE.',
      ).toBe(version);
    },
  );
});
