import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

// A copy of ASCII_FONTS in core: a schema imports no core values. tool.test.ts keeps the two lists equal.
export const ASCII_FONT_IDS = [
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

export const drawModeSpec = defineModeSpec({
  id: 'draw',
  title: 'Draw',
  input: v.object({
    text: v.pipe(v.string(), v.maxLength(500)),
    font: v.optional(v.picklist(ASCII_FONT_IDS), 'standard'),
    width: v.optional(v.pipe(v.number(), v.integer(), v.minValue(20), v.maxValue(200)), 80),
  }),
  output: v.object({ text: v.string() }),
  runsOn: 'browser',
  // figlet's wrapping costs up to about 0.4 s for the costliest accepted text (see MAX_WORD_LENGTH in core): too
  // long for the server's event loop, where the call time limit could not stop it.
  heavy: true,
  ui: { fields: { text: { widget: 'textarea' } }, outputWrap: false },
  urlFields: ['font', 'width'],
  persistFields: ['font', 'width'],
  example: { text: 'Hi', font: 'standard', width: 80 },
});

export const asciiArtSpec = defineToolSpec({
  slug: 'ascii-art',
  name: 'ASCII art text',
  description:
    'Turn text into a banner of large letters drawn with printable characters, in one of 20 FIGlet fonts. Text of up to 500 characters (printable ASCII and line breaks), with words of up to 50 characters; long lines wrap at the width you choose, from 20 to 200 characters.',
  category: 'text',
  keywords: ['ascii', 'art', 'figlet', 'banner', 'text drawer', 'big text', 'font'],
  aliases: [{ slug: 'ascii-text-drawer', mode: 'draw' }],
  modes: [drawModeSpec],
});
