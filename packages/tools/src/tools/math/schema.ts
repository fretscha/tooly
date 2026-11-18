import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

export const evaluateModeSpec = defineModeSpec({
  id: 'evaluate',
  title: 'Evaluate',
  input: v.object({ expression: v.pipe(v.string(), v.minLength(1), v.maxLength(1_000)) }),
  output: v.object({ result: v.string() }),
  runsOn: 'browser',
  // An expression can run for a long time or build large values until its limits stop it.
  heavy: true,
  urlFields: ['expression'],
  ui: { run: 'live' },
  example: { expression: '2 + 3 * sqrt(16)' },
});

export const mathSpec = defineToolSpec({
  slug: 'math',
  name: 'Math evaluator',
  description: 'Evaluate a math expression: arithmetic, functions, units, matrices and variables.',
  category: 'numbers',
  keywords: ['math', 'calculator', 'expression', 'evaluate', 'formula', 'mathjs', 'units', 'matrix'],
  aliases: [{ slug: 'math-evaluator', mode: 'evaluate' }],
  modes: [evaluateModeSpec],
});
