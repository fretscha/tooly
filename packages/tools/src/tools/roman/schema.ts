import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

export const toRomanModeSpec = defineModeSpec({
  id: 'to-roman',
  title: 'To Roman',
  input: v.object({ value: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(3_999)) }),
  output: v.object({ roman: v.string() }),
  runsOn: 'browser',
  urlFields: ['value'],
  example: { value: 1994 },
});

export const fromRomanModeSpec = defineModeSpec({
  id: 'from-roman',
  title: 'From Roman',
  // 15 characters is the longest numeral, MMMDCCCLXXXVIII (3888).
  input: v.object({ roman: v.pipe(v.string(), v.minLength(1), v.maxLength(15)) }),
  output: v.object({ value: v.number() }),
  runsOn: 'browser',
  urlFields: ['roman'],
  example: { roman: 'MCMXCIV' },
});

export const romanSpec = defineToolSpec({
  slug: 'roman',
  name: 'Roman numerals',
  description:
    'Write a number from 1 to 3999 as a Roman numeral, or read a Roman numeral in its standard spelling, in upper or lower case. Any other spelling, such as IIII, is refused.',
  category: 'numbers',
  keywords: ['roman', 'numeral', 'numerals', 'latin', 'number', 'mmxxvi'],
  aliases: [{ slug: 'roman-numeral-converter', mode: 'to-roman' }],
  modes: [toRomanModeSpec, fromRomanModeSpec],
});
