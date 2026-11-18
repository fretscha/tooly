import { ToolError } from '../errors.ts';
import { add, exact, fraction, isNegative, multiply, roundToSix, subtract, type Fraction } from '../decimal.ts';

export const TEMPERATURE_SCALES = [
  'kelvin',
  'celsius',
  'fahrenheit',
  'rankine',
  'delisle',
  'newton',
  'reaumur',
  'romer',
] as const;
export type TemperatureScale = (typeof TEMPERATURE_SCALES)[number];

const ratio = (numerator: bigint, denominator: bigint) => fraction(numerator, denominator);
const ZERO_CELSIUS = exact(273.15);
const ZERO_FAHRENHEIT = exact(459.67);
const BOILING_DELISLE = exact(373.15);
const ROMER_OFFSET = exact(7.5);
const NINE_FIFTHS = ratio(9n, 5n);

// Each scale is a straight line through kelvin, so one pair of formulas per scale covers all 64 conversions.
const TO_KELVIN: Record<TemperatureScale, (value: Fraction) => Fraction> = {
  kelvin: (value) => value,
  celsius: (value) => add(value, ZERO_CELSIUS),
  fahrenheit: (value) => multiply(add(value, ZERO_FAHRENHEIT), ratio(5n, 9n)),
  rankine: (value) => multiply(value, ratio(5n, 9n)),
  delisle: (value) => subtract(BOILING_DELISLE, multiply(value, ratio(2n, 3n))),
  newton: (value) => add(multiply(value, ratio(100n, 33n)), ZERO_CELSIUS),
  reaumur: (value) => add(multiply(value, ratio(5n, 4n)), ZERO_CELSIUS),
  romer: (value) => add(multiply(subtract(value, ROMER_OFFSET), ratio(40n, 21n)), ZERO_CELSIUS),
};

const FROM_KELVIN: Record<TemperatureScale, (kelvin: Fraction) => Fraction> = {
  kelvin: (kelvin) => kelvin,
  celsius: (kelvin) => subtract(kelvin, ZERO_CELSIUS),
  fahrenheit: (kelvin) => subtract(multiply(kelvin, NINE_FIFTHS), ZERO_FAHRENHEIT),
  rankine: (kelvin) => multiply(kelvin, NINE_FIFTHS),
  delisle: (kelvin) => multiply(subtract(BOILING_DELISLE, kelvin), ratio(3n, 2n)),
  newton: (kelvin) => multiply(subtract(kelvin, ZERO_CELSIUS), ratio(33n, 100n)),
  reaumur: (kelvin) => multiply(subtract(kelvin, ZERO_CELSIUS), ratio(4n, 5n)),
  romer: (kelvin) => add(multiply(subtract(kelvin, ZERO_CELSIUS), ratio(21n, 40n)), ROMER_OFFSET),
};

/** The same temperature on all eight scales, each rounded to six decimals. */
export function convertTemperature(input: { value: number; from: TemperatureScale }): Record<TemperatureScale, number> {
  const kelvin = TO_KELVIN[input.from](exact(input.value));
  // Before rounding: a value a hair below zero kelvin must not be turned into a valid 0 by the rounding.
  if (isNegative(kelvin)) {
    throw new ToolError('below-absolute-zero', 'The temperature is below absolute zero.', { field: 'value' });
  }
  const result = {} as Record<TemperatureScale, number>;
  for (const scale of TEMPERATURE_SCALES) result[scale] = roundToSix(FROM_KELVIN[scale](kelvin));
  return result;
}
