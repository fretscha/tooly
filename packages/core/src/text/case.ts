import {
  camelCase,
  capitalCase,
  constantCase,
  dotCase,
  kebabCase,
  pascalCase,
  pathCase,
  sentenceCase,
  snakeCase,
  trainCase,
} from 'change-case';

export type CaseStyle =
  | 'lower'
  | 'upper'
  | 'camel'
  | 'pascal'
  | 'capital'
  | 'sentence'
  | 'constant'
  | 'snake'
  | 'kebab'
  | 'dot'
  | 'path'
  | 'train';

// Fixed so that the Turkish dotless i never changes the result on a host with another default locale.
const options = { locale: 'en' } as const;

const STYLES: Record<CaseStyle, (line: string) => string> = {
  lower: (line) => line.toLocaleLowerCase('en'),
  upper: (line) => line.toLocaleUpperCase('en'),
  camel: (line) => camelCase(line, options),
  pascal: (line) => pascalCase(line, options),
  capital: (line) => capitalCase(line, options),
  sentence: (line) => sentenceCase(line, options),
  constant: (line) => constantCase(line, options),
  snake: (line) => snakeCase(line, options),
  kebab: (line) => kebabCase(line, options),
  dot: (line) => dotCase(line, options),
  path: (line) => pathCase(line, options),
  train: (line) => trainCase(line, options),
};

/**
 * Every style of the text. Each line is converted on its own, because the library would otherwise join the lines
 * into one identifier; the capturing group keeps the line endings in the odd positions, untouched.
 */
export function convertCase(text: string): Record<CaseStyle, string> {
  const parts = text.split(/(\r?\n)/);
  const result = {} as Record<CaseStyle, string>;
  for (const style of Object.keys(STYLES) as CaseStyle[]) {
    const convert = STYLES[style];
    result[style] = parts.map((part, index) => (index % 2 === 1 ? part : convert(part))).join('');
  }
  return result;
}
