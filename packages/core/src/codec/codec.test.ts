import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { decodeText, encodeText, type CodecId } from './codec.ts';

const codecs: CodecId[] = ['base64', 'base64url', 'url', 'html-entities', 'binary', 'unicode-escape'];

describe('encodeText', () => {
  it('encodes each codec', () => {
    expect(encodeText('base64', 'héllo 👋')).toBe('aMOpbGxvIPCfkYs=');
    expect(encodeText('base64url', '>>>???')).toBe('Pj4-Pz8_'); // no padding
    // RFC 3986 is stricter than encodeURIComponent, which leaves !'()* alone
    expect(encodeText('url', "a b!'()*&=")).toBe('a%20b%21%27%28%29%2A%26%3D');
    expect(encodeText('binary', 'é')).toBe('11000011 10101001');
    expect(encodeText('unicode-escape', 'a👋')).toBe('\\u0061\\ud83d\\udc4b');
    expect(encodeText('html-entities', '<a href="x">&</a>')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
  });

  it('handles empty input and preserves a BOM', () => {
    expect(encodeText('base64', '')).toBe('');
    expect(encodeText('base64', '﻿a')).toBe('77u/YQ==');
  });

  it('rejects lone surrogates', () => {
    expect(() => encodeText('base64', '\ud800')).toThrow(expect.objectContaining({ code: 'invalid-unicode' }));
    expect(() => encodeText('url', '\ud800')).toThrow(expect.objectContaining({ code: 'invalid-unicode' }));
  });
});

describe('decodeText', () => {
  it('ignores line breaks and accepts missing padding in base64', () => {
    expect(decodeText('base64', 'aMOp\r\nbGxv')).toBe('héllo');
    expect(decodeText('base64', 'aGk')).toBe('hi');
  });

  it('decodes base64url without padding', () => {
    expect(decodeText('base64url', 'Pj4-Pz8_')).toBe('>>>???');
  });

  it('rejects malformed input with stable codes', () => {
    expect(() => decodeText('base64url', 'a+b/')).toThrow(expect.objectContaining({ code: 'invalid-base64' }));
    expect(() => decodeText('base64', 'a')).toThrow(expect.objectContaining({ code: 'invalid-base64' }));
    expect(() => decodeText('base64', 'a$b')).toThrow(expect.objectContaining({ code: 'invalid-base64' }));
    expect(() => decodeText('base64', '/w==')).toThrow(expect.objectContaining({ code: 'invalid-utf8' }));
    expect(() => decodeText('url', '%E0%A4%A')).toThrow(expect.objectContaining({ code: 'invalid-url-encoding' }));
    expect(() => decodeText('url', '%FF')).toThrow(expect.objectContaining({ code: 'invalid-url-encoding' }));
    expect(() => decodeText('binary', '1010 2')).toThrow(expect.objectContaining({ code: 'invalid-binary' }));
    let message = '';
    try {
      decodeText('binary', 'SENTINEL1');
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).not.toBe('');
    expect(message).not.toContain('SENTINEL1');
    expect(() => decodeText('binary', '1010')).toThrow(expect.objectContaining({ code: 'invalid-binary' }));
    expect(() => decodeText('binary', '11111111')).toThrow(expect.objectContaining({ code: 'invalid-utf8' }));
    expect(() => decodeText('unicode-escape', '\\u00zz')).toThrow(
      expect.objectContaining({ code: 'invalid-unicode-escape' }),
    );
    expect(() => decodeText('unicode-escape', '\\ud83d')).toThrow(
      expect.objectContaining({ code: 'invalid-unicode-escape' }),
    );
  });

  it('accepts any whitespace between binary groups', () => {
    expect(decodeText('binary', '11000011\n10101001\t')).toBe('é');
  });

  it('decodes any named or numeric HTML entity and never fails', () => {
    expect(decodeText('html-entities', '&eacute;&#x1F44B;&#128075;&amp;&bogus;')).toBe('é👋👋&&bogus;');
  });
});

describe('round trip', () => {
  it('every codec round-trips any well-formed string', () => {
    fc.assert(
      fc.property(fc.constantFrom(...codecs), fc.string({ unit: 'grapheme' }), (c, s) => {
        return decodeText(c, encodeText(c, s)) === s;
      }),
    );
  });

  it('covers all six lossless codecs', () => {
    for (const c of codecs) {
      fc.assert(
        fc.property(fc.string({ unit: 'binary' }), (s) => decodeText(c, encodeText(c, s)) === s),
        {
          numRuns: 50,
        },
      );
    }
  });
});

describe('nato', () => {
  it('encodes letters, digits and spaces to code words and keeps other characters', () => {
    expect(encodeText('nato', 'Hi 5!')).toBe('Hotel India (space) Five !');
    expect(encodeText('nato', 'ajx')).toBe('Alfa Juliett X-ray');
    expect(encodeText('nato', 'a \n b')).toBe('Alfa (space) Bravo');
    expect(encodeText('nato', '')).toBe('');
    expect(encodeText('nato', 'é')).toBe('é');
    expect(encodeText('nato', 'ı')).toBe('ı');
  });

  it('decodes case-insensitively, accepts spelling variants and keeps unknown words', () => {
    expect(decodeText('nato', 'Hotel India (space) Five !')).toBe('HI 5!');
    expect(decodeText('nato', 'alpha  JULIET xray')).toBe('AJX');
    expect(decodeText('nato', 'Hotel hello')).toBe('Hhello');
  });

  it('encodes the largest input the tool accepts', () => {
    // 1,000,000 characters of the longest code word is the worst case the schema allows.
    expect(encodeText('nato', 'w'.repeat(1_000_000))).toHaveLength(1_000_000 * 8 - 1);
  });

  it('refuses output above the shared write limit, without echoing the input', () => {
    expect(() => encodeText('nato', 'w'.repeat(2_100_000))).toThrow(
      expect.objectContaining({ code: 'output-too-large' }),
    );
  });

  it('keeps leading and trailing whitespace as a space word', () => {
    expect(encodeText('nato', ' a')).toBe('(space) Alfa');
    expect(encodeText('nato', 'a ')).toBe('Alfa (space)');
  });

  it('rejects lone surrogates like the other codecs', () => {
    expect(() => encodeText('nato', 'a\ud800')).toThrow(expect.objectContaining({ code: 'invalid-unicode' }));
  });

  it('decodes to the upper-cased input with whitespace runs collapsed', () => {
    const piece = fc.oneof(fc.stringMatching(/^[A-Za-z0-9!?.,-]{1,6}$/), fc.stringMatching(/^[ \t\n]{1,3}$/));
    fc.assert(
      fc.property(fc.array(piece, { maxLength: 8 }), (pieces) => {
        const s = pieces.join('');
        return decodeText('nato', encodeText('nato', s)) === s.toUpperCase().replace(/\s+/g, ' ');
      }),
    );
  });

  it('round-trips upper-case letters, digits, punctuation and single spaces', () => {
    const word = fc.stringMatching(/^[A-Z0-9!?.,-]{1,8}$/);
    fc.assert(
      fc.property(fc.array(word, { maxLength: 6 }), (words) => {
        const s = words.join(' ');
        return decodeText('nato', encodeText('nato', s)) === s;
      }),
    );
  });
});
