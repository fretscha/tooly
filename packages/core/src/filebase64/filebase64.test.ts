import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { decodeFile, encodeFile } from './filebase64.ts';

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

describe('encodeFile', () => {
  it('encodes plain Base64 and data URIs', () => {
    expect(encodeFile({ data: png, dataUri: false })).toBe('iVBORw==');
    expect(encodeFile({ data: png, mime: 'image/png', dataUri: true })).toBe('data:image/png;base64,iVBORw==');
    expect(encodeFile({ data: new Uint8Array(0), dataUri: false })).toBe('');
  });

  it('defaults the media type of a data URI to application/octet-stream', () => {
    expect(encodeFile({ data: png, dataUri: true })).toBe('data:application/octet-stream;base64,iVBORw==');
  });

  it('does not wrap long output', () => {
    expect(encodeFile({ data: new Uint8Array(300).fill(0xff), dataUri: false })).not.toMatch(/\s/);
  });

  it('accepts parameters in the media type', () => {
    expect(encodeFile({ data: png, mime: 'text/plain;charset=utf-8', dataUri: true })).toBe(
      'data:text/plain;charset=utf-8;base64,iVBORw==',
    );
  });

  it.each([
    ['CR/LF injection', 'image/png\r\nx'],
    ['a comma', 'image/png,x'],
    ['a space', 'image/png x'],
    ['a quote', 'text/plain;charset="utf-8"'],
    ['a missing subtype', 'image'],
    ['an empty string', ''],
    ['a trailing newline', 'image/png\n'],
    ['more than 255 characters', `image/${'a'.repeat(250)}`],
  ])('rejects a media type with %s', (_name, mime) => {
    expect(() => encodeFile({ data: png, mime, dataUri: true })).toThrow(
      expect.objectContaining({ code: 'invalid-mime' }),
    );
  });

  it('validates the media type even when it is not used', () => {
    expect(() => encodeFile({ data: png, mime: 'a b', dataUri: false })).toThrow(
      expect.objectContaining({ code: 'invalid-mime' }),
    );
    expect(encodeFile({ data: png, mime: 'image/png', dataUri: false })).toBe('iVBORw==');
  });
});

describe('decodeFile', () => {
  it('decodes a data URI', () => {
    expect(decodeFile('data:image/png;base64,iVBORw==')).toEqual({ data: png, mime: 'image/png' });
  });

  it('defaults the media type for plain Base64', () => {
    expect(decodeFile('iVBORw==').mime).toBe('application/octet-stream');
    expect(decodeFile('iVBORw==').data).toEqual(png);
  });

  it('returns empty data for empty input', () => {
    expect(decodeFile('')).toEqual({ data: new Uint8Array(0), mime: 'application/octet-stream' });
  });

  it('accepts unpadded, URL-safe and line-broken Base64', () => {
    expect(decodeFile('iVBORw').data).toEqual(png);
    expect(decodeFile('iVBO\r\nRw==\n').data).toEqual(png);
    expect(decodeFile('Pj4-Pz8_').data).toEqual(new Uint8Array([0x3e, 0x3e, 0x3e, 0x3f, 0x3f, 0x3f]));
    expect(decodeFile('data:application/octet-stream;base64,Pj4-\nPz8_').data).toEqual(
      new Uint8Array([0x3e, 0x3e, 0x3e, 0x3f, 0x3f, 0x3f]),
    );
  });

  it('rejects invalid Base64', () => {
    for (const bad of ['!!!!', 'iVBORw=x', 'a', 'Pj4+Pz8_', 'data:image/png;base64,@@@']) {
      expect(() => decodeFile(bad)).toThrow(expect.objectContaining({ code: 'invalid-base64' }));
    }
  });

  it('rejects a data URI without the base64 marker', () => {
    expect(() => decodeFile('data:image/png,notbase64')).toThrow(
      expect.objectContaining({ code: 'unsupported-data-uri' }),
    );
    expect(() => decodeFile('data:image/png;base64;charset=utf-8,iVBORw==')).toThrow(
      expect.objectContaining({ code: 'unsupported-data-uri' }),
    );
    expect(() => decodeFile('data:image/png;base64')).toThrow(
      expect.objectContaining({ code: 'unsupported-data-uri' }),
    );
  });

  it('matches the scheme and marker case-insensitively and lower-cases type/subtype', () => {
    expect(decodeFile('DATA:Image/PNG;BASE64,iVBORw==')).toEqual({ data: png, mime: 'image/png' });
  });

  it('preserves other parameters without the base64 marker', () => {
    expect(decodeFile('data:text/plain;charset=utf-8;base64,aGk=').mime).toBe('text/plain;charset=utf-8');
  });

  it('uses the RFC 2397 default for an empty media type', () => {
    expect(decodeFile('data:;base64,aGk=').mime).toBe('text/plain;charset=US-ASCII');
  });

  // The API returns this mime as a Content-Type header for attacker-supplied bytes.
  it.each([
    ['percent-encoded CRLF', 'data:image/png%0d%0aX-Evil:1;base64,iVBORw=='],
    ['raw CRLF', 'data:image/png\r\nX-Evil: 1;base64,iVBORw=='],
    ['a quote', 'data:text/plain;charset="x";base64,iVBORw=='],
    ['a space', 'data:image/p ng;base64,iVBORw=='],
    ['an over-long value', `data:image/${'a'.repeat(300)};base64,iVBORw==`],
  ])('rejects a media type with %s', (_name, uri) => {
    expect(() => decodeFile(uri)).toThrow(expect.objectContaining({ code: 'invalid-mime' }));
  });

  it('never returns a mime outside the grammar', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), (media) => {
        try {
          const { mime } = decodeFile(`data:${media};base64,aGk=`);
          expect(mime).toMatch(
            /^[A-Za-z0-9][\w!#$&^.+-]*\/[A-Za-z0-9][\w!#$&^.+-]*(;[\w!#$&*^.+|~-]+=[\w!#$&*^.+|~-]+)*$/,
          );
        } catch (error) {
          expect(['invalid-mime', 'unsupported-data-uri']).toContain((error as { code?: string }).code);
        }
      }),
    );
  });
});

describe('round trip', () => {
  it('decodeFile(encodeFile(x)) returns the same bytes', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 512 }), fc.boolean(), (data, dataUri) => {
        expect(decodeFile(encodeFile({ data, dataUri })).data).toEqual(data);
      }),
    );
  });
});
