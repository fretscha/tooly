import { describe, expect, it } from 'vitest';
import { escapeMarkup } from './escape.ts';

describe('escapeMarkup', () => {
  it('writes the five markup characters as entities, & first so nothing is escaped twice', () => {
    expect(escapeMarkup(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
    expect(escapeMarkup('&lt;')).toBe('&amp;lt;');
  });

  it('turns a smuggled element into text', () => {
    expect(escapeMarkup('</text><script>alert(1)</script>')).toBe('&lt;/text&gt;&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('keeps tab and line breaks and ordinary text, including umlauts and emoji', () => {
    expect(escapeMarkup('a\tb\nc\rd Grüße 😀')).toBe('a\tb\nc\rd Grüße 😀');
  });

  it('drops the C0 control characters other than tab and line breaks', () => {
    for (let code = 0; code < 0x20; code++) {
      const char = String.fromCharCode(code);
      const kept = code === 0x09 || code === 0x0a || code === 0x0d;
      expect(escapeMarkup(`a${char}b`)).toBe(kept ? `a${char}b` : 'ab');
    }
  });

  it('drops DEL and the C1 range U+0080 to U+009F, which XML discourages and renderers treat inconsistently', () => {
    for (let code = 0x7f; code <= 0x9f; code++) {
      expect(escapeMarkup(`a${String.fromCharCode(code)}b`)).toBe('ab');
    }
    // The characters on either side of the range stay.
    expect(escapeMarkup(' ~')).toBe(' ~');
  });

  it('drops U+FFFE and U+FFFF, which make an XML document ill-formed', () => {
    expect(escapeMarkup('a￾b￿c')).toBe('abc');
  });
});
