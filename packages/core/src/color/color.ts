// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="./culori.d.ts" />
import {
  clampRgb,
  colorsNamed,
  modeA98,
  modeHsl,
  modeHwb,
  modeLab,
  modeLch,
  modeLrgb,
  modeOklab,
  modeOklch,
  modeP3,
  modeProphoto,
  modeRec2020,
  modeRgb,
  modeXyz50,
  modeXyz65,
  parse,
  useMode,
  type Color,
} from 'culori/fn';
import { ToolError } from '../errors.ts';

const INVALID = 'The text is not a colour that can be converted.';

// Only the spaces CSS can name are registered, so the build carries those and no other colour space. `parse` reads
// the syntax of every registered mode (`lab()`, `color(display-p3 ...)`, ...).
for (const mode of [modeA98, modeLab, modeLrgb, modeOklab, modeP3, modeProphoto, modeRec2020, modeXyz50, modeXyz65])
  useMode(mode);
const toRgb = useMode(modeRgb);
const toHsl = useMode(modeHsl);
const toHwb = useMode(modeHwb);
const toLch = useMode(modeLch);
const toOklch = useMode(modeOklch);

// The CSS names by value, the alphabetically first name winning where two share one (aqua/cyan, gray/grey).
const NAMES = new Map<number, string>();
for (const name of Object.keys(colorsNamed).sort()) {
  const value = colorsNamed[name];
  if (value !== undefined && !NAMES.has(value)) NAMES.set(value, name);
}

export interface ColorOutput {
  hex: string;
  rgb: string;
  hsl: string;
  hwb: string;
  lch: string;
  oklch: string;
  cmyk: string;
  name: string;
}

// `toFixed` rounds the exact binary value and treats +x and -x alike; `Number` drops the trailing zeros, and `String`
// writes -0 as 0.
const round = (value: number, decimals = 2) => Number(value.toFixed(decimals));
const text = (value: number, decimals = 2) => String(round(value, decimals));
// A hue of 359.999 prints as 360, which is the hue 0 and must be written so.
const hue = (value: number) => {
  const rounded = round(((value % 360) + 360) % 360);
  return String(rounded >= 360 ? 0 : rounded);
};
const byteHex = (unit: number) =>
  Math.round(Math.min(1, Math.max(0, unit)) * 255)
    .toString(16)
    .padStart(2, '0');

// A component the colour leaves out (`none`) counts as zero, as CSS does when a colour is converted. A number that is
// not finite (`1e999`) is not a colour.
function component(color: Color, key: string): number {
  const value = color[key];
  if (value === undefined) return 0;
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new RangeError('not finite');
  return value;
}

export function convertColor(input: string): ColorOutput {
  const invalid = () => new ToolError('invalid-color', INVALID, { field: 'color' });
  try {
    const trimmed = typeof input === 'string' ? input.trim() : '';
    if (trimmed === '') throw invalid();
    const parsed = parse(trimmed);
    if (parsed === undefined) throw invalid();
    // The library turns an out-of-range number (`1e400`) into NaN or Infinity and converts it to something else;
    // refuse it here, before any conversion.
    for (const value of Object.values(parsed))
      if (typeof value === 'number' && !Number.isFinite(value)) throw invalid();
    const converted = toRgb(parsed);
    if (converted === undefined) throw invalid();
    const clamped = clampRgb({
      mode: 'rgb',
      r: component(converted, 'r'),
      g: component(converted, 'g'),
      b: component(converted, 'b'),
    });
    const [r, g, b] = [component(clamped, 'r'), component(clamped, 'g'), component(clamped, 'b')] as [
      number,
      number,
      number,
    ];
    const alpha = converted.alpha === undefined ? 1 : Math.min(1, Math.max(0, component(converted, 'alpha')));
    // An alpha that prints as 1 is opaque everywhere. The hex keeps the 8-bit value rather than the printed one, so a
    // hex input comes back unchanged.
    const opaque = round(alpha) === 1;
    const tail = opaque ? '' : ` / ${text(alpha)}`;

    const rgbColor = { mode: 'rgb', r, g, b } satisfies Color;
    const hsl = toHsl(rgbColor);
    const hwb = toHwb(rgbColor);
    const lch = toLch(rgbColor);
    const oklch = toOklch(rgbColor);
    if (hsl === undefined || hwb === undefined || lch === undefined || oklch === undefined) throw invalid();

    const hex = `#${byteHex(r)}${byteHex(g)}${byteHex(b)}${opaque ? '' : byteHex(alpha)}`;
    const k = 1 - Math.max(r, g, b);
    const ratio = (value: number) => (round(k * 100) === 100 ? '0' : text(((1 - value - k) / (1 - k)) * 100));
    // Looked up on the 8-bit value, which is what the hex shows.
    const name = opaque ? (NAMES.get(Number.parseInt(hex.slice(1, 7), 16)) ?? '') : '';
    // A colour with no chroma has no hue worth writing, whatever rounding noise the conversion left in it.
    const lchChroma = round(component(lch, 'c'));
    const oklchChroma = round(component(oklch, 'c'), 4);

    // The hue of a colour whose printed form has no hue to give (no saturation, no chroma, pure white or black) is
    // written 0, whatever noise the conversion left in it (white from lch() comes back with a hue of 69).
    const [hslS, hslL, hwbW, hwbB] = [
      round(component(hsl, 's') * 100),
      round(component(hsl, 'l') * 100),
      round(component(hwb, 'w') * 100),
      round(component(hwb, 'b') * 100),
    ];
    const hslHue = hslS === 0 || hslL === 0 || hslL === 100 ? '0' : hue(component(hsl, 'h'));
    const hwbHue = hwbW + hwbB >= 100 ? '0' : hue(component(hwb, 'h'));
    return {
      hex,
      rgb: `rgb(${text(r * 255)} ${text(g * 255)} ${text(b * 255)}${tail})`,
      hsl: `hsl(${hslHue} ${String(hslS)}% ${String(hslL)}%${tail})`,
      hwb: `hwb(${hwbHue} ${String(hwbW)}% ${String(hwbB)}%${tail})`,
      lch: `lch(${text(component(lch, 'l'))} ${String(lchChroma)} ${lchChroma === 0 ? '0' : hue(component(lch, 'h'))}${tail})`,
      oklch: `oklch(${text(component(oklch, 'l'), 4)} ${String(oklchChroma)} ${oklchChroma === 0 ? '0' : hue(component(oklch, 'h'))}${tail})`,
      cmyk: `cmyk(${ratio(r)}% ${ratio(g)}% ${ratio(b)}% ${text(k * 100)}%${tail})`,
      name,
    };
  } catch (error) {
    if (error instanceof ToolError) throw error;
    // No cause is kept: the library's exceptions are its own wording and a surface could end up sending one.
    throw invalid();
  }
}
