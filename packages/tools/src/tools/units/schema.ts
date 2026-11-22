import type { TemperatureScale } from '@tooly/core';
import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

// Keyed by core's TemperatureScale, so the compiler flags a scale missing here or unknown to core.
const SCALES: Record<TemperatureScale, true> = {
  kelvin: true,
  celsius: true,
  fahrenheit: true,
  rankine: true,
  delisle: true,
  newton: true,
  reaumur: true,
  romer: true,
};

export const temperatureModeSpec = defineModeSpec({
  id: 'temperature',
  title: 'Temperature',
  input: v.object({
    value: v.pipe(v.number(), v.minValue(-1e12), v.maxValue(1e12)),
    from: v.optional(v.picklist(Object.keys(SCALES) as TemperatureScale[]), 'celsius'),
  }),
  output: v.object({
    kelvin: v.number(),
    celsius: v.number(),
    fahrenheit: v.number(),
    rankine: v.number(),
    delisle: v.number(),
    newton: v.number(),
    reaumur: v.number(),
    romer: v.number(),
  }),
  runsOn: 'browser',
  urlFields: ['value', 'from'],
  persistFields: ['from'],
  example: { value: 36.6, from: 'celsius' },
});

export const percentageModeSpec = defineModeSpec({
  id: 'percentage',
  title: 'Percentage',
  input: v.object({
    operation: v.optional(v.picklist(['of', 'ratio', 'change']), 'of'),
    a: v.pipe(v.number(), v.minValue(-1e15), v.maxValue(1e15)),
    b: v.pipe(v.number(), v.minValue(-1e15), v.maxValue(1e15)),
  }),
  output: v.object({ result: v.number() }),
  runsOn: 'browser',
  urlFields: ['operation', 'a', 'b'],
  example: { operation: 'of', a: 15, b: 200 },
});

export const unitsSpec = defineToolSpec({
  slug: 'units',
  name: 'Units',
  description:
    'Convert a temperature between eight scales, or work out a percentage: a percent of a number, what percent one number is of another, and the change between two numbers. Results are rounded to six decimals.',
  category: 'numbers',
  keywords: [
    'units',
    'temperature',
    'celsius',
    'fahrenheit',
    'kelvin',
    'rankine',
    'delisle',
    'newton',
    'reaumur',
    'romer',
    'percentage',
    'percent',
    'ratio',
    'change',
  ],
  aliases: [
    { slug: 'temperature-converter', mode: 'temperature' },
    { slug: 'percentage-calculator', mode: 'percentage' },
  ],
  modes: [temperatureModeSpec, percentageModeSpec],
});
