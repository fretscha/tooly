import { describe, expect, it } from 'vitest';
import { registry } from './index.ts';

// Manifest text is published unchanged in the OpenAPI document and the CLI help, where the input does reach a server
// (API) or never sees a browser (CLI). Claims about where data stays belong in the web UI's message catalogue only.
const SURFACE_SPECIFIC = /\b(browser|page|tab|locally|device|offline|never leaves?|stays? (in|on))\b/i;

describe('shipped tool manifests', () => {
  const texts = registry.tools.flatMap((tool) => [
    [`${tool.slug} name`, tool.name],
    [`${tool.slug} description`, tool.description],
    ...tool.modes.map((mode) => [`${tool.slug}/${mode.id} title`, mode.title]),
  ]);

  it.each(texts)('%s makes no claim that only holds on one surface', (_where, text) => {
    expect(text).not.toMatch(SURFACE_SPECIFIC);
  });
});
