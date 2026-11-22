import { describe, expect, it } from 'vitest';
import { svgDataUrl } from './svgDataUrl.ts';

const PREFIX = 'data:image/svg+xml;base64,';

function decode(url: string): string {
  return new TextDecoder().decode(Uint8Array.from(atob(url.slice(PREFIX.length)), (char) => char.charCodeAt(0)));
}

describe('svgDataUrl', () => {
  it('encodes the UTF-8 bytes, so umlauts and emoji survive', () => {
    const svg = '<svg>Grüße 😀</svg>';
    const url = svgDataUrl(svg);
    expect(url.startsWith(PREFIX)).toBe(true);
    expect(url).toMatch(/^data:image\/svg\+xml;base64,[A-Za-z0-9+/]+=*$/);
    expect(decode(url)).toBe(svg);
  });

  it('handles a document larger than one encoding block', () => {
    const svg = `<svg>${'ü'.repeat(100_000)}</svg>`;
    expect(decode(svgDataUrl(svg))).toBe(svg);
  });
});
