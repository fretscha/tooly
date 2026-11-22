import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  MAX_MAGNITUDE,
  formatNumber,
  formatRatio,
  formatWithUnit,
  parseValues,
  summarise,
  toBulletList,
  toMarkdownTable,
  type SuiteRow,
} from './stats.ts';

const row = (patch: Partial<SuiteRow> = {}): SuiteRow => ({
  position: 1,
  name: 'A',
  samples: 1,
  mean: 1,
  variance: 0,
  ratio: 1,
  ...patch,
});

describe('parseValues', () => {
  it('reads numbers separated by spaces, commas, semicolons and line breaks, and counts the rest', () => {
    expect(parseValues('10, 12;14\n 1.5  x 1e3')).toEqual({ values: [10, 12, 14, 1.5], invalid: 2 });
  });

  it('accepts only finite plain decimals', () => {
    const bad = [
      '1e3',
      '1E3',
      'Infinity',
      '-Infinity',
      'NaN',
      '0x10',
      '1.5x',
      '1_000',
      '+5',
      '.5',
      '5.',
      '--1',
      '1.2.3',
      '١٢',
    ];
    expect(parseValues(bad.join(' '))).toEqual({ values: [], invalid: bad.length });
    expect(parseValues('0 -3 007 -0.25 12.50')).toEqual({ values: [0, -3, 7, -0.25, 12.5], invalid: 0 });
  });

  it('treats a thousands separator as a separator, so 1,000 is two values', () => {
    expect(parseValues('1,000')).toEqual({ values: [1, 0], invalid: 0 });
  });

  it('counts -0 as 0', () => {
    const { values } = parseValues('-0 -0.0');
    expect(values).toEqual([0, 0]);
    expect(values.every((value) => Object.is(value, 0))).toBe(true);
  });

  it('returns nothing for empty or blank text', () => {
    expect(parseValues('')).toEqual({ values: [], invalid: 0 });
    expect(parseValues(' \n ,; ')).toEqual({ values: [], invalid: 0 });
  });

  it('refuses a magnitude above the bound, so no result can overflow', () => {
    expect(MAX_MAGNITUDE).toBe(1e16);
    expect(parseValues('10000000000000000 -10000000000000000')).toEqual({ values: [1e16, -1e16], invalid: 0 });
    expect(parseValues('20000000000000000 -20000000000000000 1' + '0'.repeat(400))).toEqual({ values: [], invalid: 3 });
  });
});

describe('summarise', () => {
  it('sorts by mean, drops empty suites and computes mean, sample variance and ratio', () => {
    const rows = summarise([
      { name: 'B', values: [20, 20] },
      { name: 'A', values: [10, 12, 14] },
      { name: 'empty', values: [] },
    ]);
    expect(rows).toEqual([
      { position: 1, name: 'A', samples: 3, mean: 12, variance: 4, ratio: 1 },
      { position: 2, name: 'B', samples: 2, mean: 20, variance: 0, ratio: 20 / 12 },
    ]);
  });

  it('gives a ratio of null when the lowest mean is not above 0', () => {
    expect(
      summarise([
        { name: 'z', values: [0] },
        { name: 'y', values: [5] },
      ]).map((r) => r.ratio),
    ).toEqual([null, null]);
  });

  it('sorts negative means first and gives every ratio null', () => {
    const rows = summarise([
      { name: 'up', values: [4] },
      { name: 'down', values: [-3, -5] },
      { name: 'zero', values: [0] },
    ]);
    expect(rows.map((r) => [r.name, r.mean, r.ratio])).toEqual([
      ['down', -4, null],
      ['zero', 0, null],
      ['up', 4, null],
    ]);
  });

  it('keeps input order for equal means', () => {
    const rows = summarise([
      { name: 'first', values: [5] },
      { name: 'low', values: [1] },
      { name: 'second', values: [4, 6] },
      { name: 'third', values: [5, 5, 5] },
    ]);
    expect(rows.map((r) => [r.position, r.name])).toEqual([
      [1, 'low'],
      [2, 'first'],
      [3, 'second'],
      [4, 'third'],
    ]);
  });

  it('gives a variance of 0 for one value', () => {
    expect(summarise([{ name: 'a', values: [3] }])[0]?.variance).toBe(0);
  });

  it('gives exactly 0 variance and the exact mean for identical values', () => {
    const [only] = summarise([{ name: 'a', values: Array.from({ length: 10 }, () => 0.1) }]);
    expect(only?.variance).toBe(0);
    expect(only?.mean).toBe(0.1);
    const [big] = summarise([{ name: 'b', values: Array.from({ length: 1000 }, () => 1e15 + 0.5) }]);
    expect(big?.variance).toBe(0);
    expect(big?.mean).toBe(1e15 + 0.5);
  });

  it('keeps the variance of values that sit far from zero, where the sum-of-squares formula gives garbage', () => {
    const values = [1e15 + 1, 1e15 + 2, 1e15 + 3];
    const naive =
      (values.reduce((s, x) => s + x * x, 0) - values.length * (values.reduce((s, x) => s + x, 0) / 3) ** 2) / 2;
    expect(naive).not.toBe(1);
    const [only] = summarise([{ name: 'a', values }]);
    expect(only?.variance).toBe(1);
    expect(only?.mean).toBe(1e15 + 2);
  });

  it('is accurate for many values around a large offset', () => {
    const values = Array.from({ length: 5000 }, (_, index) => 1e15 + (index % 2));
    const [only] = summarise([{ name: 'a', values }]);
    expect(only?.mean).toBe(1e15 + 0.5);
    // Half the values are 0.5 below the mean and half 0.5 above: 5000 * 0.25 / 4999.
    expect(only?.variance).toBeCloseTo(1250 / 4999, 12);
  });

  it('never produces a value that is not finite at the largest accepted magnitude', () => {
    const [only] = summarise([{ name: 'a', values: [MAX_MAGNITUDE, -MAX_MAGNITUDE, MAX_MAGNITUDE, -MAX_MAGNITUDE] }]);
    expect(Number.isFinite(only?.mean)).toBe(true);
    expect(Number.isFinite(only?.variance)).toBe(true);
  });
});

describe('formatNumber', () => {
  it('rounds to four decimals and drops trailing zeros', () => {
    expect(formatNumber(12)).toBe('12');
    expect(formatNumber(100)).toBe('100');
    expect(formatNumber(1.5)).toBe('1.5');
    expect(formatNumber(20 / 12)).toBe('1.6667');
    expect(formatNumber(0.00004)).toBe('0');
    expect(formatNumber(-0.00001)).toBe('0');
    expect(formatNumber(-2.50004)).toBe('-2.5');
  });

  it('writes a large value in full, without an exponent', () => {
    expect(formatNumber(1e21)).toBe('1000000000000000000000');
    expect(formatNumber(-1e21)).toBe('-1000000000000000000000');
    expect(formatNumber(1e15)).toBe('1000000000000000');
  });

  it('shows a dash, never Infinity or NaN', () => {
    expect(formatNumber(Infinity)).toBe('–');
    expect(formatNumber(-Infinity)).toBe('–');
    expect(formatNumber(NaN)).toBe('–');
  });
});

describe('exports', () => {
  const rows = summarise([
    { name: 'B', values: [20, 20] },
    { name: 'A', values: [10, 12, 14] },
  ]);

  it('writes a Markdown table with English headings', () => {
    expect(toMarkdownTable(rows, 'ms')).toBe(
      '| Position | Suite | Samples | Mean | Variance | Ratio |\n| --- | --- | --- | --- | --- | --- |\n| 1 | A | 3 | 12 ms | 4 | 1x |\n| 2 | B | 2 | 20 ms | 0 | 1.6667x |',
    );
  });

  it('writes a bullet list', () => {
    expect(toBulletList(rows, '')).toBe(
      '- 1. A: mean 12, variance 4, 3 samples, 1x\n- 2. B: mean 20, variance 0, 2 samples, 1.6667x',
    );
    expect(toBulletList(rows, 'ms')).toBe(
      '- 1. A: mean 12 ms, variance 4, 3 samples, 1x\n- 2. B: mean 20 ms, variance 0, 2 samples, 1.6667x',
    );
  });

  it('shows a dash for a missing ratio in the table and leaves it out of the list', () => {
    const none = [row({ ratio: null })];
    expect(toMarkdownTable(none, '')).toContain('| 1 | A | 1 | 1 | 0 | – |');
    expect(toBulletList(none, '')).toBe('- 1. A: mean 1, variance 0, 1 samples');
  });

  it('escapes a pipe in a suite name', () => {
    expect(toMarkdownTable(summarise([{ name: 'a|b', values: [1] }]), '')).toContain('| a\\|b |');
  });

  it('escapes a backslash too, so a pipe cannot lose its escape', () => {
    const table = toMarkdownTable([row({ name: 'a\\|b' })], '');
    expect(table).toContain('| a\\\\\\|b |');
    expect(toMarkdownTable([row({ name: 'end\\' })], '')).toContain('| end\\\\ |');
  });

  it('turns line breaks and tabs into spaces and trims, in names and units, in both exports', () => {
    const messy = [row({ name: '  a\r\nb\tc\u2028d  ' })];
    expect(toMarkdownTable(messy, ' m\ns ')).toContain('| 1 | a b c d | 1 | 1 m s | 0 | 1x |');
    expect(toBulletList(messy, ' m\ns ')).toBe('- 1. a b c d: mean 1 m s, variance 0, 1 samples, 1x');
    expect(toMarkdownTable(messy, '')).not.toMatch(/\t|\r/);
    expect(toMarkdownTable(messy, '').split('\n')).toHaveLength(3);
  });

  it('applies the same escaping in the bullet list', () => {
    expect(toBulletList([row({ name: 'a|b\\' })], '')).toBe('- 1. a\\|b\\\\: mean 1, variance 0, 1 samples, 1x');
  });

  it("leaves characters that start Markdown or HTML alone: they are the reader's own text", () => {
    expect(toMarkdownTable([row({ name: '<b>*x*_y_`z`[l]' })], '')).toContain('| <b>*x*_y_`z`[l] |');
  });

  it('writes the headings and no rows for no suites', () => {
    expect(toMarkdownTable([], '').split('\n')).toHaveLength(2);
    expect(toBulletList([], '')).toBe('');
  });
});

describe('a ratio that is not finite', () => {
  const denormal = `0.${'0'.repeat(320)}5`;

  it('is null, never Infinity, in the rows, the table and the list', () => {
    const { values } = parseValues(denormal);
    expect(values).toEqual([5e-321]);
    const rows = summarise([
      { name: 'a', values },
      { name: 'b', values: [MAX_MAGNITUDE] },
    ]);
    expect(rows.map((r) => [r.name, r.ratio])).toEqual([
      ['a', 1],
      ['b', null],
    ]);
    expect(toMarkdownTable(rows, '')).toContain('| 2 | b | 1 | 10000000000000000 | 0 | – |');
    expect(toBulletList(rows, '')).toContain('- 2. b: mean 10000000000000000, variance 0, 1 samples');
    expect(`${toMarkdownTable(rows, '')}${toBulletList(rows, '')}`).not.toMatch(/Infinity|NaN|–x/);
  });

  it('shows a dash from formatRatio', () => {
    expect(formatRatio(Infinity)).toBe('–');
    expect(formatRatio(null)).toBe('–');
    expect(formatRatio(2)).toBe('2x');
  });

  it('leaves every numeric field of every row finite, or null for the ratio, within the accepted magnitude', () => {
    const value = fc.oneof(
      fc.constant(0),
      fc.constantFrom(5e-324, -5e-324, 5e-321, MAX_MAGNITUDE, -MAX_MAGNITUDE, 1e15 + 1),
      fc.double({ min: -MAX_MAGNITUDE, max: MAX_MAGNITUDE, noNaN: true }),
      fc.double({ min: -1e-300, max: 1e-300, noNaN: true }),
    );
    const suite = fc.record({ name: fc.string({ maxLength: 10 }), values: fc.array(value, { maxLength: 40 }) });
    fc.assert(
      fc.property(fc.array(suite, { maxLength: 20 }), (suites) => {
        const rows = summarise(suites);
        for (const row of rows) {
          expect(Number.isFinite(row.mean)).toBe(true);
          expect(Number.isFinite(row.variance)).toBe(true);
          expect(row.variance).toBeGreaterThanOrEqual(0);
          expect(row.ratio === null || Number.isFinite(row.ratio)).toBe(true);
        }
        expect(`${toMarkdownTable(rows, '')}${toBulletList(rows, '')}`).not.toMatch(/Infinity|NaN/);
      }),
      { numRuns: 300 },
    );
  });
});

describe('formatWithUnit', () => {
  it('appends a trimmed unit with a space, and nothing for an empty one', () => {
    expect(formatWithUnit(12, 'ms')).toBe('12 ms');
    expect(formatWithUnit(12, '  ms ')).toBe('12 ms');
    expect(formatWithUnit(12, '')).toBe('12');
    expect(formatWithUnit(12, '   ')).toBe('12');
  });
});
