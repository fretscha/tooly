import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

// `color` is in the page URL so a link can share the colour being looked at; a colour is not a credential.
export const convertModeSpec = defineModeSpec({
  id: 'convert',
  title: 'Convert',
  input: v.object({ color: v.pipe(v.string(), v.minLength(1), v.maxLength(100)) }),
  output: v.object({
    hex: v.string(),
    rgb: v.string(),
    hsl: v.string(),
    hwb: v.string(),
    lch: v.string(),
    oklch: v.string(),
    cmyk: v.string(),
    name: v.string(),
  }),
  runsOn: 'browser',
  urlFields: ['color'],
  example: { color: '#ff8800' },
});

export const colorSpec = defineToolSpec({
  slug: 'color',
  name: 'Colour converter',
  description:
    'Convert a CSS colour (a name, hex, rgb(), hsl(), hwb(), lab(), lch(), oklab(), oklch() or color() value) to hex, RGB, HSL, HWB, LCH, OKLCH and CMYK, and name it when it is exactly one of the CSS colour names. A colour outside the sRGB gamut is clamped into it first, and an alpha is written to two decimals.',
  category: 'web',
  keywords: ['color', 'colour', 'hex', 'rgb', 'hsl', 'hwb', 'lch', 'oklch', 'cmyk', 'css', 'converter'],
  aliases: [{ slug: 'color-converter', mode: 'convert' }],
  modes: [convertModeSpec],
});
