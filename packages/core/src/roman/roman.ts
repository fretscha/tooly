import { ToolError } from '../errors.ts';

const NUMERALS: readonly (readonly [number, string])[] = [
  [1000, 'M'],
  [900, 'CM'],
  [500, 'D'],
  [400, 'CD'],
  [100, 'C'],
  [90, 'XC'],
  [50, 'L'],
  [40, 'XL'],
  [10, 'X'],
  [9, 'IX'],
  [5, 'V'],
  [4, 'IV'],
  [1, 'I'],
];
const MIN = 1;
const MAX = 3_999;
const LETTERS = /^[IVXLCDM]+$/;

/** The standard spelling of 1 to 3999. */
export function toRoman(value: number): string {
  if (!Number.isInteger(value) || value < MIN || value > MAX)
    throw new RangeError('value must be an integer from 1 to 3999');
  let rest = value;
  let text = '';
  for (const [size, numeral] of NUMERALS) {
    while (rest >= size) {
      text += numeral;
      rest -= size;
    }
  }
  return text;
}

/** The value of a numeral, if and only if the text is exactly the spelling `toRoman` gives for it. */
export function fromRoman(text: string): number {
  // ASCII only: toUpperCase would also turn the dotless i (U+0131) into an `I`.
  const canonical = text.trim().replace(/[a-z]/g, (letter) => letter.toUpperCase());
  const invalid = () =>
    new ToolError('invalid-roman', 'The text is not a Roman numeral from I to MMMCMXCIX.', { field: 'roman' });
  if (!LETTERS.test(canonical)) throw invalid();
  // Greedy reading, the exact reverse of the writer: the round trip below then rejects every non-canonical spelling
  // (IIII, IM, VX, XIIX), which a plain subtractive sum would accept.
  let rest = canonical;
  let value = 0;
  for (const [size, numeral] of NUMERALS) {
    while (rest.startsWith(numeral)) {
      value += size;
      rest = rest.slice(numeral.length);
    }
  }
  if (rest !== '' || value < MIN || value > MAX || toRoman(value) !== canonical) throw invalid();
  return value;
}
