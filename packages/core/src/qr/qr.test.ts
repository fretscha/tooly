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

  it('refuses an SSID of more than 32 UTF-8 bytes, counting bytes and not characters', () => {
    expect(() => wifiPayload({ ssid: 'ä'.repeat(17), password: 'x', encryption: 'WPA', hidden: false })).toThrow(
      expect.objectContaining({
        code: 'ssid-too-long',
        field: 'ssid',
        message: expect.not.stringContaining('ä') as unknown,
      }),
    );
    expect(wifiPayload({ ssid: 'ä'.repeat(16), password: 'x', encryption: 'WPA', hidden: false })).toContain('S:ää');
  });
});
