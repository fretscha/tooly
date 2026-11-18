import { MAX_MS, outOfRangeError, parseInstant } from './instant.ts';

export type EtaUnit = 'seconds' | 'minutes' | 'hours' | 'days';

const UNIT_MS: Record<EtaUnit, number> = { seconds: 1_000, minutes: 60_000, hours: 3_600_000, days: 86_400_000 };
const DAY_MS = UNIT_MS.days;
const HOUR_MS = UNIT_MS.hours;
const MINUTE_MS = UNIT_MS.minutes;

const DECIMAL = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/;

/** A positive finite number as the decimal its shortest spelling names: `digits * 10 ** exponent`. */
function toDecimal(value: number): { digits: bigint; exponent: number } {
  const match = DECIMAL.exec(String(value));
  if (match === null) throw new RangeError('not a positive finite number');
  const [, whole = '', fraction = '', exponent = '0'] = match;
  return { digits: BigInt(whole + fraction), exponent: Number(exponent) - fraction.length };
}

/**
 * `ceil(total * span * unitMs / amount)` computed on the decimals the caller typed. In binary floating point 0.27
 * minutes is a hair above 16200 ms and a ceil would add a whole millisecond; epsilon tricks would instead round a
 * truly fractional result down for large values. The exact result of the decimals has neither problem.
 */
function ceilDuration(total: number, span: number, unitMs: number, amount: number): bigint {
  const t = toDecimal(total);
  const s = toDecimal(span);
  const a = toDecimal(amount);
  let numerator = t.digits * s.digits * BigInt(unitMs);
  let denominator = a.digits;
  const exponent = t.exponent + s.exponent - a.exponent;
  if (exponent >= 0) numerator *= 10n ** BigInt(exponent);
  else denominator *= 10n ** BigInt(-exponent);
  return (numerator + denominator - 1n) / denominator;
}

/** Days, hours, minutes and seconds that are not zero; the seconds carry up to three decimals. */
function describeDuration(ms: number): string {
  const parts: string[] = [];
  const days = Math.floor(ms / DAY_MS);
  const hours = Math.floor((ms % DAY_MS) / HOUR_MS);
  const minutes = Math.floor((ms % HOUR_MS) / MINUTE_MS);
  const rest = ms % MINUTE_MS;
  if (days > 0) parts.push(`${String(days)}d`);
  if (hours > 0) parts.push(`${String(hours)}h`);
  if (minutes > 0) parts.push(`${String(minutes)}m`);
  if (rest > 0) {
    // ms is a whole number, so the remainder is exact and the fraction is plain digits, never a float's spelling.
    const whole = Math.floor(rest / 1_000);
    const fraction = String(rest % 1_000)
      .padStart(3, '0')
      .replace(/0+$/, '');
    parts.push(`${String(whole)}${fraction === '' ? '' : `.${fraction}`}s`);
  }
  return parts.length === 0 ? '0s' : parts.join(' ');
}

/** When `total` items are done if `amount` are finished every `span` `unit`. An empty start means `now`. */
export function estimateEta(
  input: { total: number; amount: number; span: number; unit: EtaUnit; start: string },
  now: Date,
): { durationMs: number; duration: string; end: string } {
  const start = input.start === '' ? now : parseInstant(input.start, 'start');
  // Infinity (an amount near the smallest double) must also be refused, which the negated form does and `>` would not.
  const durationMs = Number(ceilDuration(input.total, input.span, UNIT_MS[input.unit], input.amount));
  const endMs = start.getTime() + durationMs;
  if (!(endMs <= MAX_MS)) throw outOfRangeError('total');
  return { durationMs, duration: describeDuration(durationMs), end: new Date(endMs).toISOString() };
}
