import fc from 'fast-check';
import { renderSVG } from 'uqr';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { qrSvg, wifiPayload } from './qr.ts';

// A namespace of a library cannot be spied on, so the real renderSVG is wrapped: it runs as usual unless a test makes
// the next call throw.
vi.mock('uqr', async (importOriginal) => {
  const actual = await importOriginal<typeof import('uqr')>();
  return { ...actual, renderSVG: vi.fn(actual.renderSVG) };
});

const options = { ecc: 'M' as const, foreground: '#000000', background: '#ffffff' };
const render = vi.mocked(renderSVG);

afterEach(() => {
  render.mockClear();
});

function failNextRender(error: Error): void {
  render.mockImplementationOnce(() => {
    throw error;
  });
}

function catchError(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe('qrSvg', () => {
  it('draws a quiet zone of four modules around the code, in the chosen colours', () => {
    const svg = qrSvg('hello', options);
    expect(
      svg.startsWith(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 290 290"><rect fill="#ffffff" width="290" height="290"/>' +
          '<path fill="#000000" d="M40,40h10v10h-10z',
      ),
    ).toBe(true);
    const coloured = qrSvg('hello', { ...options, foreground: '#aB12cD', background: '#00FF00' });
    expect(coloured).toContain('<rect fill="#00FF00"');
    expect(coloured).toContain('<path fill="#aB12cD"');
  });

  it('is deterministic and depends on the error correction level', () => {
    const svg = qrSvg('hello', options);
    expect(qrSvg('hello', options)).toBe(svg);
    expect(qrSvg('hello', { ...options, ecc: 'H' })).not.toBe(svg);
  });

  it('encodes the largest text that fits at level L', () => {
    expect(qrSvg('a'.repeat(2_953), { ...options, ecc: 'L' }).length).toBeGreaterThan(100_000);
  });

  it('refuses data that does not fit at the chosen level, by characters and by UTF-8 bytes', () => {
    expect(() => qrSvg('a'.repeat(2_000), { ...options, ecc: 'H' })).toThrow(
      expect.objectContaining({ code: 'too-long', field: 'text' }),
    );
    expect(() => qrSvg('é'.repeat(2_000), { ...options, ecc: 'L' })).toThrow(
      expect.objectContaining({ code: 'too-long' }),
    );
  });

  it('names the field the caller gives in the too-long error', () => {
    expect(() => qrSvg('a'.repeat(2_000), { ...options, ecc: 'H' }, 'ssid')).toThrow(
      expect.objectContaining({ code: 'too-long', field: 'ssid' }),
    );
  });

  it('drops the library error: no message and no cause that could carry the input', () => {
    const secret = 'SENTINEL-qr-input';
    failNextRender(new RangeError('Data too long', { cause: secret }));
    const caught = catchError(() => qrSvg(secret, options));
    expect(render).toHaveBeenCalledTimes(1);
    expect(caught).toEqual(
      expect.objectContaining({ code: 'too-long', message: expect.not.stringContaining('SENTINEL') as unknown }),
    );
    expect((caught as Error).cause).toBeUndefined();
  });

  it('lets any other library failure through unchanged instead of calling it too-long', () => {
    const failure = new Error('unrelated');
    failNextRender(failure);
    expect(catchError(() => qrSvg('hello', options))).toBe(failure);
    expect(render).toHaveBeenCalledTimes(1);
  });

  it.each(['red" onload="alert(1)', '#000000" onload="alert(1)', 'red', '#000', '#00000g', '#0000000', ' #000000', ''])(
    'refuses the colour %j instead of writing it into the document',
    (colour) => {
      for (const bad of [
        { ...options, foreground: colour },
        { ...options, background: colour },
      ]) {
        expect(() => qrSvg('hello', bad)).toThrow(
          expect.objectContaining({ code: 'invalid-color', message: expect.not.stringContaining('onload') as unknown }),
        );
      }
    },
  );

  it('names the colour field it refused, and refuses before it encodes anything', () => {
    expect(() => qrSvg('hello', { ...options, foreground: 'red' })).toThrow(
      expect.objectContaining({ code: 'invalid-color', field: 'foreground' }),
    );
    expect(() => qrSvg('a'.repeat(5_000), { ...options, background: 'red' })).toThrow(
      expect.objectContaining({ code: 'invalid-color', field: 'background' }),
    );
    expect(render).not.toHaveBeenCalled();
  });
});

describe('wifiPayload', () => {
  it('writes the WIFI: string with the encryption, the SSID and the password', () => {
    expect(wifiPayload({ ssid: 'Home', password: 'secret12', encryption: 'WPA', hidden: false })).toBe(
      'WIFI:T:WPA;S:Home;P:secret12;;',
    );
  });

  it('puts a backslash before \\ ; , : and " in the SSID and the password, and marks a hidden network', () => {
    expect(wifiPayload({ ssid: 'My;Net', password: 'p:a\\ss"1,', encryption: 'WEP', hidden: true })).toBe(
      'WIFI:T:WEP;S:My\\;Net;P:p\\:a\\\\ss\\"1\\,;H:true;;',
    );
  });

  it('leaves the password out of an open network, whatever was given', () => {
    expect(wifiPayload({ ssid: 'Open', password: 'ignored', encryption: 'nopass', hidden: false })).toBe(
      'WIFI:T:nopass;S:Open;;',
    );
  });

  it('refuses WPA and WEP without a password', () => {
    for (const encryption of ['WPA', 'WEP'] as const) {
      expect(() => wifiPayload({ ssid: 'Home', password: '', encryption, hidden: false })).toThrow(
        expect.objectContaining({ code: 'missing-password', field: 'password' }),
      );
    }
    expect(wifiPayload({ ssid: 'Open', password: '', encryption: 'nopass', hidden: false })).toBe(
      'WIFI:T:nopass;S:Open;;',
    );
  });

  it('refuses a WPA password under 8 characters, naming the minimum, and leaves WEP and open networks alone', () => {
    // Seven emoji are 14 UTF-16 units but 7 characters: the passphrase is counted in characters.
    for (const password of ['x', 'SECRET7', 'ä'.repeat(7), '😀'.repeat(7)]) {
      expect(() => wifiPayload({ ssid: 'Home', password, encryption: 'WPA', hidden: false }), password).toThrow(
        expect.objectContaining({
          code: 'password-too-short',
          field: 'password',
          message: expect.stringMatching(/WPA.*8 characters/) as unknown,
        }),
      );
    }
    expect(() => wifiPayload({ ssid: 'Home', password: 'SECRET7', encryption: 'WPA', hidden: false })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('SECRET7') as unknown }),
    );
    expect(wifiPayload({ ssid: 'Home', password: 'secret1!', encryption: 'WPA', hidden: false })).toBe(
      'WIFI:T:WPA;S:Home;P:secret1!;;',
    );
    expect(wifiPayload({ ssid: 'Home', password: 'ä'.repeat(8), encryption: 'WPA', hidden: false })).toContain('P:ää');
    expect(wifiPayload({ ssid: 'Home', password: 'x', encryption: 'WEP', hidden: false })).toBe(
      'WIFI:T:WEP;S:Home;P:x;;',
    );
    expect(wifiPayload({ ssid: 'Home', password: 'x', encryption: 'nopass', hidden: false })).toBe(
      'WIFI:T:nopass;S:Home;;',
    );
  });

  it('refuses an SSID of more than 32 UTF-8 bytes, counting bytes and not characters', () => {
    expect(() => wifiPayload({ ssid: 'ä'.repeat(17), password: 'x', encryption: 'WPA', hidden: false })).toThrow(
      expect.objectContaining({
        code: 'ssid-too-long',
        field: 'ssid',
        message: expect.not.stringContaining('ä') as unknown,
      }),
    );
    expect(wifiPayload({ ssid: 'ä'.repeat(16), password: 'secret12', encryption: 'WPA', hidden: false })).toContain(
      'S:ää',
    );
  });
});

describe('wifiPayload and hex-looking values', () => {
  // A phone reads a value of hex digits only as hex-encoded bytes, unless it is wrapped in raw double quotes.
  it('wraps an SSID of hex digits in raw double quotes', () => {
    expect(wifiPayload({ ssid: 'deadbeef', password: 'secret12', encryption: 'WPA', hidden: false })).toBe(
      'WIFI:T:WPA;S:"deadbeef";P:secret12;;',
    );
    expect(wifiPayload({ ssid: '1234ABCD', password: 'secret12', encryption: 'WPA', hidden: false })).toContain(
      'S:"1234ABCD";',
    );
  });

  it('wraps a password of hex digits in raw double quotes, and leaves one with other characters alone', () => {
    expect(wifiPayload({ ssid: 'Home', password: '12345678', encryption: 'WPA', hidden: false })).toBe(
      'WIFI:T:WPA;S:Home;P:"12345678";;',
    );
    expect(wifiPayload({ ssid: 'Home', password: '1234567g', encryption: 'WPA', hidden: false })).toBe(
      'WIFI:T:WPA;S:Home;P:1234567g;;',
    );
  });

  it('refuses an encryption other than WPA, WEP or nopass, without echoing it', () => {
    expect(() =>
      wifiPayload({ ssid: 'Home', password: 'x', encryption: 'WPA;S:evil' as 'WPA', hidden: false }),
    ).toThrow(
      expect.objectContaining({
        code: 'invalid-encryption',
        field: 'encryption',
        message: expect.not.stringContaining('evil') as unknown,
      }),
    );
  });
});

/** A reader of the format as phones read it: fields split at an unescaped ;, one pair of raw quotes stripped. */
function parseWifi(payload: string): Record<string, string> {
  expect(payload.startsWith('WIFI:')).toBe(true);
  expect(payload.endsWith(';;')).toBe(true);
  const fields: string[] = [];
  let current = '';
  const body = payload.slice('WIFI:'.length, -1);
  for (let i = 0; i < body.length; i += 1) {
    const char = body.charAt(i);
    if (char === '\\') {
      current += char + body.charAt(i + 1);
      i += 1;
    } else if (char === ';') {
      fields.push(current);
      current = '';
    } else current += char;
  }
  const parsed: Record<string, string> = {};
  for (const field of fields.filter((entry) => entry !== '')) {
    const colon = field.indexOf(':');
    let value = field.slice(colon + 1);
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    // Unquoted hex digits are read as hex-encoded bytes (the de-facto format of ZXing, Android and iOS).
    else if (['S', 'P'].includes(field.slice(0, colon)) && /^[0-9a-fA-F]+$/.test(value)) value = `hex-decoded:${value}`;
    parsed[field.slice(0, colon)] = value.replace(/\\(.)/gs, '$1');
  }
  return parsed;
}

describe('wifiPayload read back as a phone reads it', () => {
  // Lengths count characters (code points): each unit below is one, the emoji included.
  const text = (maxLength: number, minLength = 1) =>
    fc.oneof(
      fc.string({
        unit: fc.constantFrom('a', 'Z', '0', '9', 'f', 'F', ' ', '\\', ';', ',', ':', '"', 'ä', '😀'),
        minLength,
        maxLength,
      }),
      fc.stringMatching(new RegExp(`^[0-9a-fA-F]{${String(minLength)},${String(maxLength)}}$`)),
    );

  it('gives back the typed SSID and password for any value, including hex, quotes, separators and spaces', () => {
    fc.assert(
      fc.property(
        text(8),
        // A WPA password has at least 8 characters; WEP takes any length.
        fc.oneof(fc.tuple(text(16, 8), fc.constant('WPA' as const)), fc.tuple(text(8), fc.constant('WEP' as const))),
        fc.boolean(),
        (ssid, [password, encryption], hidden) => {
          const parsed = parseWifi(wifiPayload({ ssid, password, encryption, hidden }));
          expect(parsed['S']).toBe(ssid);
          expect(parsed['P']).toBe(password);
          expect(parsed['T']).toBe(encryption);
          expect(parsed['H']).toBe(hidden ? 'true' : undefined);
        },
      ),
      { numRuns: 500 },
    );
  });

  it('reads an open network back without a password', () => {
    fc.assert(
      fc.property(text(8), fc.string(), (ssid, password) => {
        const parsed = parseWifi(wifiPayload({ ssid, password, encryption: 'nopass', hidden: false }));
        expect(parsed['S']).toBe(ssid);
        expect(parsed['P']).toBeUndefined();
      }),
    );
  });
});
