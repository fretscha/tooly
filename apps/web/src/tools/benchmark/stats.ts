/** The limits the page enforces; they live here so the tests and the page agree. */
export const MAX_SUITES = 20;
export const MAX_NAME_LENGTH = 60;
export const MAX_UNIT_LENGTH = 20;
export const MAX_VALUES_LENGTH = 10_000;
/**
 * Larger values are counted as invalid. With at most 5,000 values per suite, 1e16 keeps every sum, mean and variance
 * far below the largest double, so no result can be `Infinity` or `NaN`.
 */
export const MAX_MAGNITUDE = 1e16;

const DASH = '–';
const PLAIN_DECIMAL = /^-?\d+(?:\.\d+)?$/;

/** Numbers separated by spaces, commas, semicolons or line breaks; `invalid` counts the tokens that are no finite
 *  plain decimal within the bound. */
export function parseValues(text: string): { values: number[]; invalid: number } {
  const values: number[] = [];
  let invalid = 0;
  for (const token of text.split(/[\s,;]+/)) {
    if (token === '') continue;
    const value = PLAIN_DECIMAL.test(token) ? Number(token) : Number.NaN;
    if (!Number.isFinite(value) || Math.abs(value) > MAX_MAGNITUDE) {
      invalid += 1;
      continue;
    }
    // -0 prints as "-0" in places; a measurement of minus zero is zero.
    values.push(value === 0 ? 0 : value);
  }
  return { values, invalid };
}

export interface SuiteRow {
  position: number;
  name: string;
  samples: number;
  mean: number;
  variance: number;
  ratio: number | null;
}

// Welford's update keeps the running deviation from the mean, so values that are large and close together do not
// cancel in a difference of big sums, and identical values give a variance of exactly 0.
function meanAndVariance(values: readonly number[]): { mean: number; variance: number } {
  let mean = 0;
  let squares = 0;
  let count = 0;
  for (const value of values) {
    count += 1;
    const delta = value - mean;
    mean += delta / count;
    squares += delta * (value - mean);
  }
  return { mean, variance: count > 1 ? squares / (count - 1) : 0 };
}

/** Suites without values are left out. Sorted by mean, lowest first, ties in input order. `variance` is the sample
 *  variance (0 for one value). `ratio` is mean / lowest mean, `null` when the lowest mean is not above 0. */
export function summarise(suites: ReadonlyArray<{ name: string; values: readonly number[] }>): SuiteRow[] {
  const measured = suites
    .filter((suite) => suite.values.length > 0)
    .map((suite, order) => ({
      order,
      name: suite.name,
      samples: suite.values.length,
      ...meanAndVariance(suite.values),
    }));
  measured.sort((a, b) => a.mean - b.mean || a.order - b.order);
  const lowest = measured[0]?.mean ?? 0;
  return measured.map(({ name, samples, mean, variance }, index) => {
    // A denormal lowest mean against a large one overflows the division; no ratio is better than "Infinityx".
    const ratio = lowest > 0 ? mean / lowest : null;
    return {
      position: index + 1,
      name,
      samples,
      mean,
      variance,
      ratio: ratio !== null && Number.isFinite(ratio) ? ratio : null,
    };
  });
}

/** Rounded to four decimals, trailing zeros dropped. */
export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return DASH;
  // toFixed switches to an exponent from 1e21 on; every double that large is a whole number, so write it out.
  if (Math.abs(value) >= 1e21) return BigInt(value).toString();
  const fixed = value.toFixed(4);
  const trimmed = fixed.includes('.') ? fixed.replace(/0+$/, '').replace(/\.$/, '') : fixed;
  return trimmed === '-0' ? '0' : trimmed;
}

// Names and the unit are the user's text inside a Markdown table: a line break would end the row, a pipe would start a
// cell, and a backslash would let the reader's own text undo the escape of the next character.
function inline(text: string): string {
  return text
    .replace(/[\r\n\t\v\f\u2028\u2029]+/g, ' ')
    .trim()
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|');
}

/** The number followed by the unit, which is trimmed; the page and the exports both write a mean this way. */
export const formatWithUnit = (value: number, unit: string): string => {
  const text = formatNumber(value);
  const trimmed = unit.trim();
  return trimmed === '' ? text : `${text} ${trimmed}`;
};
/** The ratio as the table shows it; a dash when there is none. */
export const formatRatio = (ratio: number | null): string =>
  ratio === null || !Number.isFinite(ratio) ? DASH : `${formatNumber(ratio)}x`;

export function toMarkdownTable(rows: readonly SuiteRow[], unit: string): string {
  const cleanUnit = inline(unit);
  return [
    '| Position | Suite | Samples | Mean | Variance | Ratio |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows.map(
      (row) =>
        `| ${String(row.position)} | ${inline(row.name)} | ${String(row.samples)} | ${formatWithUnit(row.mean, cleanUnit)} | ${formatNumber(row.variance)} | ${formatRatio(row.ratio)} |`,
    ),
  ].join('\n');
}

export function toBulletList(rows: readonly SuiteRow[], unit: string): string {
  const cleanUnit = inline(unit);
  return rows
    .map((row) => {
      const parts = [
        `mean ${formatWithUnit(row.mean, cleanUnit)}`,
        `variance ${formatNumber(row.variance)}`,
        `${String(row.samples)} samples`,
      ];
      if (row.ratio !== null) parts.push(`${formatNumber(row.ratio)}x`);
      return `- ${String(row.position)}. ${inline(row.name)}: ${parts.join(', ')}`;
    })
    .join('\n');
}
