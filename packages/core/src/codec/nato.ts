import { ToolError } from '../errors.ts';
import { MAX_WRITTEN_LENGTH } from '../format/limits.ts';

const LETTERS = [
  'Alfa',
  'Bravo',
  'Charlie',
  'Delta',
  'Echo',
  'Foxtrot',
  'Golf',
  'Hotel',
  'India',
  'Juliett',
  'Kilo',
  'Lima',
  'Mike',
  'November',
  'Oscar',
  'Papa',
  'Quebec',
  'Romeo',
  'Sierra',
  'Tango',
  'Uniform',
  'Victor',
  'Whiskey',
  'X-ray',
  'Yankee',
  'Zulu',
];
const DIGITS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const SPACE_WORD = '(space)';

const WORD_BY_CHAR = new Map<string, string>([
  ...LETTERS.map((word, i): [string, string] => [String.fromCharCode(65 + i), word]),
  ...DIGITS.map((word, i): [string, string] => [String(i), word]),
]);

const CHAR_BY_WORD = new Map<string, string>([
  ...[...WORD_BY_CHAR].map(([char, word]): [string, string] => [word.toLowerCase(), char]),
  // Common alternative spellings; the ICAO spellings above are what encoding produces.
  ['alpha', 'A'],
  ['juliet', 'J'],
  ['xray', 'X'],
  [SPACE_WORD, ' '],
]);

export function encodeNato(text: string): string {
  const words: string[] = [];
  let length = 0;
  // Code words are up to 8 characters, so the output can be ~9x the input; check before building it.
  const push = (word: string): void => {
    length += word.length + 1;
    if (length > MAX_WRITTEN_LENGTH) {
      throw new ToolError('output-too-large', 'The NATO spelling of the text is too large.');
    }
    words.push(word);
  };
  let inSpace = false;
  for (const char of text) {
    if (/\s/u.test(char)) {
      if (!inSpace) {
        push(SPACE_WORD);
      }
      inSpace = true;
      continue;
    }
    inSpace = false;
    // Only ASCII is folded: toUpperCase would turn the dotless 'ı' into 'I' and spell it as India.
    push(WORD_BY_CHAR.get(/[a-z]/.test(char) ? char.toUpperCase() : char) ?? char);
  }
  return words.join(' ');
}

export function decodeNato(text: string): string {
  return text
    .split(/\s+/u)
    .filter((token) => token !== '')
    .map((token) => CHAR_BY_WORD.get(token.toLowerCase()) ?? token)
    .join('');
}
