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

// A schema's top-level field names. Object schemas carry `entries`; unions and variants carry `options`, whose fields
// all count so that a credential in any branch is seen.
function fieldNames(schema: unknown): string[] {
  const node = schema as { entries?: Record<string, unknown>; options?: unknown[] };
  if (node.entries) return Object.keys(node.entries);
  if (node.options) return node.options.flatMap(fieldNames);
  return [];
}

const SECRET_INPUT_FIELDS = ['password', 'passphrase', 'key', 'secret', 'mnemonic', 'token'];
const SECRET_OUTPUT_FIELDS = ['privateKey', 'token', 'secret', 'mnemonic'];

describe('the secret rule for crypto modes', () => {
  const modes = registry.tools
    .filter((tool) => tool.category === 'crypto')
    .flatMap((tool) => tool.modes.map((mode) => ({ label: `${tool.slug}/${mode.id}`, mode })));

  it('covers the crypto category', () => {
    expect(modes.length).toBeGreaterThan(15);
  });

  // Pins what the rule recognises, so a field reader that stops understanding a schema shape (and so passes
  // vacuously), or a new credential mode that nobody listed, turns this red.
  it('recognises exactly the modes known to carry credential fields', () => {
    const recognised = modes
      .filter(
        ({ mode }) =>
          [
            ...fieldNames(mode.input).filter((name) => SECRET_INPUT_FIELDS.includes(name)),
            ...fieldNames(mode.output).filter((name) => SECRET_OUTPUT_FIELDS.includes(name)),
          ].length > 0,
      )
      .map(({ label }) => label)
      .sort();
    expect(recognised).toEqual(
      [
        'bip39/from-entropy',
        'bip39/generate',
        'bip39/to-entropy',
        'encrypt/decrypt',
        'encrypt/encrypt',
        'hash/hmac',
        'jwt/decode',
        'jwt/sign',
        'jwt/verify',
        'key-pair/generate',
        'otp/generate',
        'otp/new-secret',
        'otp/verify',
        'password-hash/hash',
        'password-hash/verify',
        'password-strength/analyse',
        'token/generate',
      ].sort(),
    );
  });

  it.each(modes.map(({ label, mode }) => [label, mode] as const))(
    '%s is secret when it takes or returns a credential',
    (_label, mode) => {
      const credentials = [
        ...fieldNames(mode.input).filter((name) => SECRET_INPUT_FIELDS.includes(name)),
        ...fieldNames(mode.output).filter((name) => SECRET_OUTPUT_FIELDS.includes(name)),
      ];
      if (credentials.length > 0) expect(mode.secret, `credential fields: ${credentials.join(', ')}`).toBe(true);
    },
  );

  it.each(modes.filter(({ mode }) => mode.secret).map(({ label, mode }) => [label, mode] as const))(
    '%s declares no urlFields or persistFields',
    (_label, mode) => {
      expect(mode.urlFields ?? []).toEqual([]);
      expect(mode.persistFields ?? []).toEqual([]);
    },
  );
});

describe('the image field of a mode', () => {
  const modes = registry.tools.flatMap((tool) =>
    tool.modes.map((mode) => ({ label: `${tool.slug}/${mode.id}`, mode })),
  );

  it('is used by the SVG placeholder at least', () => {
    expect(modes.filter(({ mode }) => mode.ui?.imageField !== undefined).map(({ label }) => label)).toContain(
      'svg-placeholder/generate',
    );
  });

  it.each(modes.filter(({ mode }) => mode.ui?.imageField !== undefined))(
    '$label names a string field of its output',
    ({ mode }) => {
      const entries = (mode.output as { entries?: Record<string, { type: string }> }).entries;
      expect(entries?.[mode.ui?.imageField ?? '']?.type).toBe('string');
    },
  );
});
