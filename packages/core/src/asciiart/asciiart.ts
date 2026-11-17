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
// figlet's word wrapping is superlinear in the length of a word (a run without a space or line break): 500 x 'W' at
// width 20 took about 29 s. Measured over all 20 fonts at width 20, 500-character texts of 50-character words cost at
// most about 420 ms (lean, '/'); 40 cost 280 ms and 32 cost 185 ms. The mode also runs in the server's worker pool.
const MAX_WORD_LENGTH = 50;
const WORD_TOO_LONG = `A word can have at most ${String(MAX_WORD_LENGTH)} characters; add a space or a line break.`;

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
  let run = 0;
  for (const char of text) {
    run = char === ' ' || char === '\n' ? 0 : run + 1;
    if (run > MAX_WORD_LENGTH) throw new ToolError('word-too-long', WORD_TOO_LONG, { field: 'text' });
  }
  // The library turns an empty text into blank rows; nothing to draw is nothing.
  if (text.trim() === '') return '';
  assertWithinLimit(text.length * MAX_ROWS * (input.width + 1));
  await registerFont(input.font);
  return figlet.textSync(text, { font: input.font, width: input.width, whitespaceBreak: true });
}
