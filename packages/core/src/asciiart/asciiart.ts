import figlet from 'figlet/browser';
import { ToolError } from '../errors.ts';
import { assertWithinLimit } from '../format/limits.ts';
import { FONT_LOADERS } from './fonts.ts';

export const ASCII_FONTS = [
  'standard',
  'slant',
  'big',
  'small',
  'banner',
  'block',
  'bubble',
  'digital',
  'doom',
  'ghost',
  'graffiti',
  'isometric1',
  'lean',
  'mini',
  'script',
  'shadow',
  'speed',
  'star-wars',
  'larry-3d',
  'ansi-shadow',
] as const;

export type AsciiFont = (typeof ASCII_FONTS)[number];

// The tallest of the bundled fonts has 12 rows; a font can put every character on a line of its own.
const MAX_ROWS = 16;
// Printable ASCII and line breaks: the fonts draw nothing else, and a missing glyph would be silently dropped.
const DRAWABLE = /^[\n -~]*$/;

const registered = new Set<AsciiFont>();

async function registerFont(font: AsciiFont): Promise<void> {
  if (registered.has(font)) return;
  const { default: data } = await FONT_LOADERS[font]();
  figlet.parseFont(font, data);
  registered.add(font);
}

export async function drawAscii(input: { text: string; font: AsciiFont; width: number }): Promise<string> {
  const text = input.text.replace(/\r\n?/g, '\n');
  if (!DRAWABLE.test(text)) {
    throw new ToolError('unsupported-characters', 'Only printable ASCII characters and line breaks can be drawn.', {
      field: 'text',
    });
  }
  // The library turns an empty text into blank rows; nothing to draw is nothing.
  if (text.trim() === '') return '';
  assertWithinLimit(text.length * MAX_ROWS * (input.width + 1));
  await registerFont(input.font);
  return figlet.textSync(text, { font: input.font, width: input.width, whitespaceBreak: true });
}
