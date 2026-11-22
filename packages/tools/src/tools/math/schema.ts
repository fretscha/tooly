import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

export const evaluateModeSpec = defineModeSpec({
  id: 'evaluate',
  title: 'Evaluate',
  input: v.object({ expression: v.pipe(v.string(), v.minLength(1), v.maxLength(1_000)) }),
  output: v.object({ result: v.string() }),
  runsOn: 'browser',
  // An expression can run for a long time (the 5 s limit stops it); every value it makes is a scalar.
  heavy: true,
  urlFields: ['expression'],
  ui: { run: 'live' },
  example: { expression: '2 + 3 * sqrt(16)' },
});

export const mathSpec = defineToolSpec({
  slug: 'math',
  name: 'Math evaluator',
  description:
    'Evaluate a math expression of numbers, units, complex numbers, variables and functions, including your own; lists, matrices and text are not accepted. Results have fourteen significant digits.',
  category: 'numbers',
  keywords: ['math', 'calculator', 'expression', 'evaluate', 'formula', 'mathjs', 'units'],
  aliases: [{ slug: 'math-evaluator', mode: 'evaluate' }],
  modes: [evaluateModeSpec],
});
