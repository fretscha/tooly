import { describe, expect, it } from 'vitest';
import { convertTemperature } from './temperature.ts';

describe('convertTemperature', () => {
  it('converts the freezing and boiling points of water', () => {
    expect(convertTemperature({ value: 0, from: 'celsius' })).toEqual({
      kelvin: 273.15,
      celsius: 0,
      fahrenheit: 32,
      rankine: 491.67,
      delisle: 150,
      newton: 0,
      reaumur: 0,
      romer: 7.5,
    });
    expect(convertTemperature({ value: 100, from: 'celsius' })).toEqual({
      kelvin: 373.15,
      celsius: 100,
      fahrenheit: 212,
      rankine: 671.67,
      delisle: 0,
      newton: 33,
      reaumur: 80,
      romer: 60,
    });
  });

  it('reads every scale', () => {
    expect(convertTemperature({ value: -40, from: 'fahrenheit' }).celsius).toBe(-40);
    expect(convertTemperature({ value: 0, from: 'kelvin' })).toMatchObject({
      celsius: -273.15,
      fahrenheit: -459.67,
      rankine: 0,
      delisle: 559.725,
    });
    expect(convertTemperature({ value: 33, from: 'newton' }).celsius).toBe(100);
    expect(convertTemperature({ value: 80, from: 'reaumur' }).celsius).toBe(100);
    expect(convertTemperature({ value: 60, from: 'romer' }).celsius).toBe(100);
    expect(convertTemperature({ value: 0, from: 'delisle' }).celsius).toBe(100);
    expect(convertTemperature({ value: 671.67, from: 'rankine' }).celsius).toBe(100);
  });

  it('gives the value a person computes by hand, not a binary float artefact', () => {
    // 98.6 °F is exactly 37 °C; in binary floating point (98.6 - 32) * 5 / 9 is 36.99999999999999.
    expect(convertTemperature({ value: 98.6, from: 'fahrenheit' }).celsius).toBe(37);
    expect(convertTemperature({ value: 36.6, from: 'celsius' }).fahrenheit).toBe(97.88);
    expect(convertTemperature({ value: 36.6, from: 'celsius' }).kelvin).toBe(309.75);
  });

  it('rounds to six decimals, half away from zero, on the exact value', () => {
    // 1 K = 1.8 °R exactly; 0.0000005 K is a half at the sixth decimal of the kelvin output.
    expect(convertTemperature({ value: 0.0000005, from: 'kelvin' }).kelvin).toBe(0.000001);
    expect(convertTemperature({ value: 0.0000004, from: 'kelvin' }).kelvin).toBe(0);
    expect(convertTemperature({ value: -0.0000005, from: 'celsius' }).celsius).toBe(-0.000001);
    // 459.67 + 1 = 460.67 degrees Rankine is 255.92777... K, a repeating decimal.
    expect(convertTemperature({ value: 1, from: 'kelvin' }).delisle).toBe(558.225);
    expect(convertTemperature({ value: 0, from: 'rankine' }).kelvin).toBe(0);
    expect(convertTemperature({ value: 1, from: 'fahrenheit' }).kelvin).toBe(255.927778);
  });

  it('never returns a negative zero', () => {
    const result = convertTemperature({ value: -0.0000001, from: 'celsius' });
    for (const scale of Object.keys(result) as (keyof typeof result)[]) {
      expect(Object.is(result[scale], -0)).toBe(false);
    }
    expect(Object.is(result.celsius, 0)).toBe(true);
    expect(Object.is(convertTemperature({ value: -0, from: 'celsius' }).celsius, 0)).toBe(true);
  });

  it('accepts absolute zero and refuses anything below it', () => {
    expect(convertTemperature({ value: -273.15, from: 'celsius' }).kelvin).toBe(0);
    expect(convertTemperature({ value: 559.725, from: 'delisle' }).kelvin).toBe(0);
    for (const [value, from] of [
      [-0.01, 'kelvin'],
      [-273.16, 'celsius'],
      [559.73, 'delisle'],
      [-0.01, 'rankine'],
    ] as const) {
      expect(() => convertTemperature({ value, from })).toThrow(
        expect.objectContaining({ code: 'below-absolute-zero', field: 'value' }),
      );
    }
  });

  it('checks absolute zero before rounding', () => {
    // -0.0000001 K rounds to 0 but is still below absolute zero.
    expect(() => convertTemperature({ value: -0.0000001, from: 'kelvin' })).toThrow(
      expect.objectContaining({ code: 'below-absolute-zero' }),
    );
  });

  it('does not echo the value in the error message', () => {
    expect(() => convertTemperature({ value: -12345.678, from: 'kelvin' })).toThrow(
      expect.objectContaining({
        code: 'below-absolute-zero',
        message: expect.not.stringContaining('12345') as unknown,
      }),
    );
  });

  it('handles the largest inputs', () => {
    // Delisle runs backwards: a large negative value is hot. A double keeps about 15 digits, so six decimals show
    // only up to 1e9 here.
    expect(convertTemperature({ value: -1e9, from: 'delisle' }).kelvin).toBe(666667039.816667);
    expect(Number.isFinite(convertTemperature({ value: -1e12, from: 'delisle' }).kelvin)).toBe(true);
    expect(convertTemperature({ value: 1e12, from: 'kelvin' }).fahrenheit).toBe(Number('1799999999540.33'));
  });
});
