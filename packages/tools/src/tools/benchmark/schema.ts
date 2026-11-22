import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

export const buildModeSpec = defineModeSpec({
  id: 'build',
  title: 'Benchmark builder',
  input: v.object({}),
  output: v.object({}),
  runsOn: 'browser',
  // The page turns the values typed into it into a table and two texts; there is no input to send, so a request
  // would have nothing to compute.
  api: false,
  example: {},
});

export const benchmarkSpec = defineToolSpec({
  slug: 'benchmark',
  name: 'Benchmark builder',
  description: 'Compare named suites of measured values: mean, variance and ratio, as a table, Markdown and a list.',
  category: 'devops',
  keywords: ['benchmark', 'performance', 'comparison', 'mean', 'variance', 'markdown', 'table'],
  aliases: [{ slug: 'benchmark-builder', mode: 'build' }],
  modes: [buildModeSpec],
});
