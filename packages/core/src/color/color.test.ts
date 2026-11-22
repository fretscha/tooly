import fc from 'fast-check';
import { describe, expect, test, vi } from 'vitest';
import { convertColor } from './color.ts';

// ES module exports cannot be spied on, so the library's `parse` is wrapped once and made to throw on demand.
const library = vi.hoisted(() => ({ calls: 0, fail: false }));
vi.mock('culori/fn', async (importOriginal) => {
  const original = await importOriginal<typeof import('culori/fn')>();
  return {
    ...original,
    parse: (text: string) => {
      library.calls += 1;
      if (library.fail) throw new Error('culori internals: secret');
      return original.parse(text);
    },
  };
});

const invalid = expect.objectContaining({ code: 'invalid-color', field: 'color' }) as unknown;

describe('convertColor', () => {
  test('colours', () => {
    const orange = {
      hex: '#ff8800',
      rgb: 'rgb(255 136 0)',
      hsl: 'hsl(32 100% 50%)',
      hwb: 'hwb(32 0% 0%)',
      lch: 'lch(69.4 86.39 61.14)',
      oklch: 'oklch(0.7442 0.1812 56.46)',
      cmyk: 'cmyk(0% 46.67% 100% 0%)',
      name: '',
    };
    for (const text of ['#ff8800', ' #F80 ', 'rgb(255 136 0)', 'rgb(255, 136, 0)', 'hsl(32 100% 50%)'])
      expect(convertColor(text)).toEqual(orange);
    expect(convertColor('rebeccapurple')).toMatchObject({
      hex: '#663399',
      hsl: 'hsl(270 50% 40%)',
      hwb: 'hwb(270 20% 40%)',
      name: 'rebeccapurple',
    });
    expect(convertColor('#f80c')).toMatchObject({ hex: '#ff8800cc', rgb: 'rgb(255 136 0 / 0.8)', name: '' });
    expect(convertColor('#00ffff').name).toBe('aqua');
    expect(convertColor('#808080')).toMatchObject({ hsl: 'hsl(0 0% 50.2%)', name: 'gray' });
    expect(convertColor('transparent')).toMatchObject({ hex: '#00000000', name: '' });
    expect(convertColor('color(display-p3 1 0 0)').hex).toBe('#ff0000');
    for (const text of ['nonsense', '#ggg', '   ', 'rgb(1 2)']) expect(() => convertColor(text)).toThrow(invalid);
  });

  test('alpha is written to two decimals, in every output, and left out when it rounds to 1', () => {
    expect(convertColor('#ff880080')).toEqual({
      hex: '#ff880080',
      rgb: 'rgb(255 136 0 / 0.5)',
      hsl: 'hsl(32 100% 50% / 0.5)',
      hwb: 'hwb(32 0% 0% / 0.5)',
      lch: 'lch(69.4 86.39 61.14 / 0.5)',
      oklch: 'oklch(0.7442 0.1812 56.46 / 0.5)',
      cmyk: 'cmyk(0% 46.67% 100% 0% / 0.5)',
      name: '',
    });
    expect(convertColor('rgb(255 0 0 / 50%)')).toMatchObject({ hex: '#ff000080', rgb: 'rgb(255 0 0 / 0.5)' });
    expect(convertColor('rgb(255 0 0 / 0.333)')).toMatchObject({ rgb: 'rgb(255 0 0 / 0.33)' });
    expect(convertColor('transparent')).toMatchObject({ rgb: 'rgb(0 0 0 / 0)', hsl: 'hsl(0 0% 0% / 0)' });
    // 0.999 prints as 1, so the colour is opaque: six digits, no alpha anywhere, and the name applies.
    expect(convertColor('rgb(255 0 0 / 0.999)')).toEqual(convertColor('red'));
    expect(convertColor('rgb(255 0 0 / 0.5)').name).toBe('');
    // An alpha outside 0..1 is clamped, as CSS does.
    expect(convertColor('rgb(255 0 0 / 2)').hex).toBe('#ff0000');
    expect(convertColor('rgb(255 0 0 / -1)').hex).toBe('#ff000000');
    expect(convertColor('rgb(255 0 0 / 1e999)').hex).toBe('#ff0000');
  });

  test('the hex keeps the exact 8-bit alpha of a hex input, whatever the two-decimal alpha says', () => {
    expect(convertColor('#ff880081')).toMatchObject({ hex: '#ff880081', rgb: 'rgb(255 136 0 / 0.51)' });
  });

  test('the colour is clamped into the sRGB gamut before anything is written', () => {
    expect(convertColor('rgb(300 -20 0)')).toMatchObject({ hex: '#ff0000', rgb: 'rgb(255 0 0)', name: 'red' });
    expect(convertColor('lab(50 120 -120)').hex).toMatch(/^#[0-9a-f]{6}$/);
    expect(convertColor('oklch(1 0.4 120)').hex).toMatch(/^#[0-9a-f]{6}$/);
  });

  test('none components count as zero, an alpha of none as opaque', () => {
    expect(convertColor('hsl(none 50% 50%)')).toMatchObject({ rgb: 'rgb(191.25 63.75 63.75)', hsl: 'hsl(0 50% 50%)' });
    expect(convertColor('rgb(255 136 0 / none)').hex).toBe('#ff8800');
    expect(convertColor('rgb(none none none)').hex).toBe('#000000');
  });

  test('a hue is written between 0 and 359.99, and 0 when the colour has none', () => {
    expect(convertColor('hsl(360 100% 50%)')).toMatchObject({ hsl: 'hsl(0 100% 50%)', hwb: 'hwb(0 0% 0%)' });
    expect(convertColor('hsl(359.999 100% 50%)').hsl).toBe('hsl(0 100% 50%)');
    expect(convertColor('hsl(-30 100% 50%)').hsl).toBe('hsl(330 100% 50%)');
    for (const text of ['#000', '#808080', '#fff']) {
      const { hsl, hwb, lch, oklch } = convertColor(text);
      expect(hsl).toMatch(/^hsl\(0 0% /);
      expect(hwb).toMatch(/^hwb\(0 /);
      expect(lch).toMatch(/ 0 0\)$/);
      expect(oklch).toMatch(/ 0 0\)$/);
    }
    expect(convertColor('#808080')).toMatchObject({ lch: 'lch(53.59 0 0)', oklch: 'oklch(0.5999 0 0)' });
    expect(convertColor('oklch(0.5 0 none)').oklch).toBe('oklch(0.5 0 0)');
  });

  test('a negative zero is written 0', () => {
    expect(convertColor('rgb(-0 0 0)').rgb).toBe('rgb(0 0 0)');
    for (const out of Object.values(convertColor('#000'))) expect(out).not.toContain('-0');
  });

  test('cmyk of black has no ratios, of a mid grey has only k', () => {
    expect(convertColor('#000').cmyk).toBe('cmyk(0% 0% 0% 100%)');
    expect(convertColor('#808080').cmyk).toBe('cmyk(0% 0% 0% 49.8%)');
    expect(convertColor('#fff').cmyk).toBe('cmyk(0% 0% 0% 0%)');
  });

  test('the name is the alphabetically first of the names sharing a value', () => {
    expect(convertColor('#ff00ff').name).toBe('fuchsia');
    expect(convertColor('#00ffff').name).toBe('aqua');
    expect(convertColor('#808080').name).toBe('gray');
    expect(convertColor('#d2b48c').name).toBe('tan');
    expect(convertColor('#d2b48d').name).toBe('');
  });

  test('colours that are not a value are refused with the fixed error', () => {
    for (const text of [
      '',
      'currentcolor',
      'ButtonFace',
      'Canvas',
      'color-mix(in srgb, red, blue)',
      'rgb(from red r g b)',
      'light-dark(red, blue)',
      '#12',
      '#12345',
      'rgb(1e999 0 0)',
      'hsl(1e400 50% 50%)',
      'red blue',
      '#ff8800;',
    ])
      expect(() => convertColor(text)).toThrow(invalid);
  });

  test('the message never echoes the input', () => {
    expect(() => convertColor('nonsense-secret')).toThrow(
      expect.objectContaining({ code: 'invalid-color', message: expect.not.stringContaining('secret') as unknown }),
    );
  });

  test('a library that throws ends as the fixed error, without a cause', () => {
    library.fail = true;
    library.calls = 0;
    try {
      let caught: unknown;
      try {
        convertColor('#fff');
      } catch (error) {
        caught = error;
      }
      expect(caught).toEqual(
        expect.objectContaining({
          code: 'invalid-color',
          field: 'color',
          message: expect.not.stringContaining('secret') as unknown,
        }),
      );
      expect(caught).not.toHaveProperty('cause');
      expect(library.calls).toBe(1);
    } finally {
      library.fail = false;
    }
  });
});

describe('convertColor round trips', () => {
  const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
  const byte = fc.integer({ min: 0, max: 255 });

  test('the hex of a hex is the hex, and the rgb string reads back to it', () => {
    fc.assert(
      fc.property(byte, byte, byte, (r, g, b) => {
        const input = hex(r, g, b);
        const out = convertColor(input);
        expect(out.hex).toBe(input);
        expect(convertColor(out.rgb).hex).toBe(input);
      }),
      { numRuns: 2_000 },
    );
  });

  test('the hsl and hwb strings read back to the same hex', () => {
    // Exact, not within one step: all 16,777,216 colours were checked once (scratch script in the task report), and
    // none came back different, so two decimals of a hue and of a percentage are enough to name every byte.
    fc.assert(
      fc.property(byte, byte, byte, (r, g, b) => {
        const input = hex(r, g, b);
        const out = convertColor(input);
        expect(convertColor(out.hsl).hex).toBe(input);
        expect(convertColor(out.hwb).hex).toBe(input);
      }),
      { numRuns: 2_000 },
    );
  });

  test('an alpha written as eight digits keeps its hex', () => {
    fc.assert(
      fc.property(byte, byte, byte, byte, (r, g, b, a) => {
        const input = `${hex(r, g, b)}${a.toString(16).padStart(2, '0')}`;
        // An alpha that prints as 1 loses its digits, which is the rule.
        expect(convertColor(input).hex).toBe(a >= 254 ? hex(r, g, b) : input);
      }),
      { numRuns: 1_000 },
    );
  });
});
