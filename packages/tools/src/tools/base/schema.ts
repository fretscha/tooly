import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

const base = v.pipe(v.number(), v.integer(), v.minValue(2), v.maxValue(64));

export const convertModeSpec = defineModeSpec({
  id: 'convert',
  title: 'Convert',
  input: v.object({
    value: v.pipe(v.string(), v.minLength(1), v.maxLength(1_000)),
    from: v.optional(base, 10),
    to: v.optional(base, 36),
    uppercase: v.optional(v.boolean(), false),
  }),
  output: v.object({
    binary: v.string(),
    octal: v.string(),
    decimal: v.string(),
    hex: v.string(),
    base64: v.string(),
    custom: v.string(),
  }),
  runsOn: 'browser',
  urlFields: ['value', 'from', 'to', 'uppercase'],
  persistFields: ['to', 'uppercase'],
  example: { value: '255', from: 10, to: 36, uppercase: false },
});

export const baseSpec = defineToolSpec({
  slug: 'base',
  name: 'Base converter',
  description:
    'Convert an integer of any size between number bases 2 to 64. The digits are 0-9 and a-z up to base 36, read in either case; bases 37 to 64 use 0-9, a-z, A-Z, + and /, and are case-sensitive. The value may start with a minus sign and takes at most 1,000 characters.',
  category: 'numbers',
  keywords: ['base', 'radix', 'binary', 'octal', 'decimal', 'hex', 'hexadecimal', 'base36', 'base64', 'integer'],
  aliases: [{ slug: 'base-converter', mode: 'convert' }],
  modes: [convertModeSpec],
});
