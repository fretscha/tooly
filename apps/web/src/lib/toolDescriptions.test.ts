import { readFileSync } from 'node:fs';
import { registry } from '@tooly/tools';
import { describe, expect, it } from 'vitest';

const english = JSON.parse(readFileSync(`${import.meta.dirname}/../../messages/en.json`, 'utf8')) as Record<
  string,
  unknown
>;

// The manifest's description feeds the OpenAPI document and the CLI, the catalogue's the pages. Two spellings of one
// sentence drift apart unnoticed, so English has one source of truth: the manifest, and the catalogue repeats it.
//
// Exactly two tools may add a sentence about where data stays after the manifest text: the web page's privacy
// statement is worth keeping, but the manifest text also serves the API and the CLI, where "in your browser" would be
// false, and manifests.test.ts forbids such wording there. Their catalogue sentence must start with the manifest text.
const WITH_PRIVACY_NOTE = ['jwt', 'otp'];

const catalogueText = (slug: string): unknown => english[`tool_${slug.replaceAll('-', '_')}_description`];

describe('tool descriptions', () => {
  it.each(registry.tools.filter((tool) => !WITH_PRIVACY_NOTE.includes(tool.slug)))(
    '$slug: the manifest and the English catalogue carry the same sentence',
    (tool) => {
      expect(catalogueText(tool.slug)).toBe(tool.description);
    },
  );

  it.each(WITH_PRIVACY_NOTE)('%s: the catalogue starts with the manifest text and adds to it', (slug) => {
    const manifest = registry.getTool(slug)?.description;
    const catalogue = catalogueText(slug);
    expect(manifest, `${slug} is registered`).toBeDefined();
    expect(typeof catalogue === 'string' && catalogue.startsWith(`${manifest ?? ''} `), `${slug} starts with it`).toBe(
      true,
    );
    // An entry whose two texts became equal is stale: take the tool off the list.
    expect(catalogue).not.toBe(manifest);
  });
});
