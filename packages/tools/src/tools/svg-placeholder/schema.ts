import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

// Only #rrggbb ever reaches the SVG's attributes, so a colour cannot carry markup.
const colour = (fallback: string) =>
  v.optional(v.pipe(v.string(), v.regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour written as #rrggbb.')), fallback);

export const generateModeSpec = defineModeSpec({
  id: 'generate',
  title: 'Generate',
  input: v.object({
    width: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(10_000)), 600),
    height: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(10_000)), 400),
    text: v.optional(v.pipe(v.string(), v.maxLength(100)), ''),
    fontSize: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1_000)), 40),
    background: colour('#cccccc'),
    color: colour('#333333'),
  }),
  output: v.object({ svg: v.string(), dataUri: v.string() }),
  runsOn: 'browser',
  ui: { imageField: 'svg' },
  urlFields: ['width', 'height', 'text', 'fontSize', 'background', 'color'],
  example: { width: 600, height: 400, text: 'Hello', fontSize: 40, background: '#cccccc', color: '#333333' },
});

export const svgPlaceholderSpec = defineToolSpec({
  slug: 'svg-placeholder',
  name: 'SVG placeholder generator',
  description:
    'Make a placeholder image as an SVG: a coloured rectangle of the size you choose, with a line of text in the middle (the size itself when you give none). Sizes up to 10,000 by 10,000, text up to 100 characters, colours written as #rrggbb. Get the SVG source and a Base64 data URI.',
  category: 'web',
  keywords: ['svg', 'placeholder', 'image', 'dummy', 'rectangle', 'data uri', 'banner'],
  aliases: [{ slug: 'svg-placeholder-generator', mode: 'generate' }],
  modes: [generateModeSpec],
});
