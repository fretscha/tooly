import { describe, expect, it } from 'vitest';
import { constantTimeEqual, encodeBytes, hexToBytes, utf8Bytes } from './encoding.ts';

describe('utf8Bytes', () => {
  it('encodes text as UTF-8', () => {
    expect(utf8Bytes('a👋', 'text')).toEqual(new Uint8Array([0x61, 0xf0, 0x9f, 0x91, 0x8b]));
  });

  it('refuses a lone surrogate, names the field and never echoes the input', () => {
    let thrown: unknown;
    try {
      utf8Bytes('MARKER-ZQ\ud83d', 'key');
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toMatchObject({
      code: 'invalid-unicode',
      field: 'key',
      message: 'The value contains a lone surrogate and cannot be encoded as UTF-8.',
    });
    expect((thrown as Error).message).not.toContain('MARKER-ZQ');
  });
});

describe('encodeBytes', () => {
  const bytes = new Uint8Array([0xfb, 0xff, 0x0f, 0xa0]);

  it('encodes every ByteEncoding', () => {
    expect(encodeBytes(bytes, 'hex')).toBe('fbff0fa0');
    expect(encodeBytes(bytes, 'base64')).toBe('+/8PoA==');
    expect(encodeBytes(bytes, 'base64url')).toBe('-_8PoA');
    expect(encodeBytes(new Uint8Array([0x0f, 0xa0]), 'binary')).toBe('0000111110100000');
  });

  it('encodes no bytes as the empty string', () => {
    for (const encoding of ['hex', 'base64', 'base64url', 'binary'] as const) {
      expect(encodeBytes(new Uint8Array(), encoding)).toBe('');
    }
  });
});

describe('hexToBytes', () => {
  it('reads even-length hex in either case', () => {
    expect(hexToBytes('00fF', 'entropy')).toEqual(new Uint8Array([0, 255]));
    expect(hexToBytes('', 'entropy')).toEqual(new Uint8Array());
  });

  it('refuses anything else, naming the field', () => {
    for (const bad of ['0', 'zz', '0x00', ' 00', '00\n']) {
      expect(() => hexToBytes(bad, 'entropy')).toThrow(
        expect.objectContaining({ code: 'invalid-hex', field: 'entropy' }),
      );
    }
  });
});

describe('constantTimeEqual', () => {
  it('compares bytes and lengths', () => {
    expect(constantTimeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true);
    expect(constantTimeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 3]))).toBe(false);
    expect(constantTimeEqual(new Uint8Array([1]), new Uint8Array([1, 2]))).toBe(false);
    expect(constantTimeEqual(new Uint8Array(), new Uint8Array())).toBe(true);
  });
});
