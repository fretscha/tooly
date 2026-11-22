import { describe, expect, it } from 'vitest';
import { svgPlaceholder } from './placeholder.ts';

const base = { width: 600, height: 400, text: '', fontSize: 40, background: '#cccccc', color: '#333333' };

function refusal(input: Parameters<typeof svgPlaceholder>[0]): { code?: string; field?: string; message: string } {
  try {
    svgPlaceholder(input);
  } catch (error) {
    return error as { code?: string; field?: string; message: string };
  }
  throw new Error('the input was accepted');
}

describe('svgPlaceholder', () => {
  it('draws the size as text when no text is given', () => {
    const { svg, dataUri } = svgPlaceholder(base);
    expect(svg).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400" viewBox="0 0 600 400"><rect width="600" height="400" fill="#cccccc"/>' +
        '<text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" font-family="monospace" font-size="40" fill="#333333">600x400</text></svg>',
    );
    expect(atob(dataUri.replace('data:image/svg+xml;base64,', ''))).toBe(svg);
  });

  it('escapes text that tries to become markup', () => {
    const { svg } = svgPlaceholder({ ...base, text: '</text><script>alert(1)</script>&"\'' });
    expect(svg).toContain('>&lt;/text&gt;&lt;script&gt;alert(1)&lt;/script&gt;&amp;&quot;&#39;</text>');
    expect(svg).not.toContain('<script');
  });

  it('encodes the UTF-8 bytes of text with umlauts and emoji', () => {
    const { svg, dataUri } = svgPlaceholder({ ...base, text: 'Grüße 😀' });
    expect(dataUri).toMatch(/^data:image\/svg\+xml;base64,[A-Za-z0-9+/]+=*$/);
    const bytes = Uint8Array.from(atob(dataUri.replace('data:image/svg+xml;base64,', '')), (c) => c.charCodeAt(0));
    expect(new TextDecoder().decode(bytes)).toBe(svg);
    expect(svg).toContain('>Grüße 😀</text>');
  });

  it('accepts upper-case hex colours', () => {
    expect(svgPlaceholder({ ...base, background: '#ABCDEF' }).svg).toContain('fill="#ABCDEF"');
  });

  // Core is a published package: a caller that skips the schema must not be able to break out of an attribute.
  it.each(['red', '#ccc', '#cccccc" onload="alert(1)', '#cccccc ', 'url(#x)', ''])('refuses the colour %j', (bad) => {
    for (const field of ['background', 'color'] as const) {
      const error = refusal({ ...base, [field]: bad });
      expect(error).toMatchObject({ code: 'invalid-color', field });
      // The message must not echo the value; every string contains '', so that one is skipped.
      if (bad !== '') expect(error.message).not.toContain(bad);
    }
  });

  it.each([
    ['width', 0],
    ['width', 10_001],
    ['width', 1.5],
    ['width', Number.NaN],
    ['height', -1],
    ['height', 10_001],
    ['fontSize', 0],
    ['fontSize', 1_001],
  ])('refuses %s = %s', (field, value) => {
    expect(refusal({ ...base, [field]: value })).toMatchObject({ code: 'invalid-size', field });
  });

  it('accepts the largest sizes', () => {
    const { svg } = svgPlaceholder({ ...base, width: 10_000, height: 10_000, fontSize: 1_000, text: 'x'.repeat(100) });
    expect(svg).toContain('viewBox="0 0 10000 10000"');
  });
});
