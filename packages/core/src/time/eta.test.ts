import { describe, expect, it } from 'vitest';
import { estimateEta } from './eta.ts';

const NOW = new Date('2026-11-18T12:00:00.000Z');
const base = { total: 186, amount: 3, span: 5, unit: 'minutes' as const, start: '2026-11-18T08:00:00Z' };
const seconds = (total: number, extra: object = {}) =>
  estimateEta({ ...base, total, amount: 1, span: 1, unit: 'seconds', ...extra }, NOW);

describe('estimateEta', () => {
  it('adds the time the items take to the start', () => {
    expect(estimateEta(base, NOW)).toEqual({
      durationMs: 18_600_000,
      duration: '5h 10m',
      end: '2026-11-18T13:10:00.000Z',
    });
  });

  it('starts now when the start is empty', () => {
    expect(estimateEta({ ...base, start: '' }, NOW).end).toBe('2026-11-18T17:10:00.000Z');
  });

  it('rounds the duration up to a whole millisecond', () => {
    expect(estimateEta({ ...base, total: 1, amount: 3, span: 1, unit: 'seconds' }, NOW)).toMatchObject({
      durationMs: 334,
      duration: '0.334s',
    });
  });

  it('accepts fractions of items and of a unit', () => {
    expect(estimateEta({ ...base, total: 0.5, amount: 1, span: 0.5, unit: 'hours' }, NOW)).toMatchObject({
      durationMs: 900_000,
      duration: '15m',
    });
  });

  it('counts days', () => {
    expect(estimateEta({ ...base, total: 100, amount: 1, span: 1, unit: 'days' }, NOW)).toMatchObject({
      duration: '100d',
      end: '2027-02-26T08:00:00.000Z',
    });
  });

  it('names every non-zero part and skips the zero ones', () => {
    expect(seconds(90_061).duration).toBe('1d 1h 1m 1s');
    expect(seconds(3_601).duration).toBe('1h 1s');
    expect(seconds(61_500).duration).toBe('17h 5m');
  });

  it('keeps up to three decimals of the seconds without trailing zeros', () => {
    expect(seconds(1.5).duration).toBe('1.5s');
    expect(seconds(61.05).duration).toBe('1m 1.05s');
    expect(seconds(0.001).duration).toBe('0.001s');
  });

  it('reads a start with an offset', () => {
    expect(estimateEta({ ...base, start: '2026-11-18T10:00:00+02:00' }, NOW).end).toBe('2026-11-18T13:10:00.000Z');
  });

  it('refuses an end after the year 9999 on total', () => {
    expect(() => estimateEta({ ...base, total: 1e12, amount: 1, span: 1e6, unit: 'days' }, NOW)).toThrow(
      expect.objectContaining({ code: 'out-of-range', field: 'total' }),
    );
    expect(() => seconds(2, { start: '9999-12-31T23:59:59Z' })).toThrow(
      expect.objectContaining({ code: 'out-of-range', field: 'total' }),
    );
  });

  it('accepts an end on the last millisecond of 9999', () => {
    expect(seconds(0.999, { start: '9999-12-31T23:59:59Z' }).end).toBe('9999-12-31T23:59:59.999Z');
  });

  it('reports a start that is not a date on start, without quoting it', () => {
    expect(() => estimateEta({ ...base, start: 'soon' }, NOW)).toThrow(
      expect.objectContaining({
        code: 'invalid-date',
        field: 'start',
        message: expect.not.stringContaining('soon') as unknown,
      }),
    );
  });

  it('does not round a whole number of milliseconds up because of how decimals are stored', () => {
    expect(estimateEta({ ...base, total: 0.27, amount: 1, span: 1, unit: 'minutes' }, NOW).durationMs).toBe(16_200);
    expect(estimateEta({ ...base, total: 0.07, amount: 1, span: 1, unit: 'hours' }, NOW).durationMs).toBe(252_000);
    expect(estimateEta({ ...base, total: 1, amount: 3, span: 1, unit: 'seconds' }, NOW).durationMs).toBe(334);
  });

  it('matches exact integer arithmetic for every hundredth from 0.01 to 20', () => {
    const unitMs = { seconds: 1_000, minutes: 60_000, hours: 3_600_000 } as const;
    const wrong: string[] = [];
    for (const unit of ['seconds', 'minutes', 'hours'] as const) {
      for (let hundredths = 1; hundredths <= 2_000; hundredths++) {
        const exact = (hundredths * unitMs[unit]) / 100; // a whole number: every unit is a multiple of 100 ms
        const { durationMs } = estimateEta({ ...base, total: hundredths / 100, amount: 1, span: 1, unit }, NOW);
        if (durationMs !== exact) wrong.push(`${String(hundredths / 100)} ${unit}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('refuses an amount so small that the end cannot be represented, on total', () => {
    expect(() => estimateEta({ ...base, amount: Number.MIN_VALUE }, NOW)).toThrow(
      expect.objectContaining({ code: 'out-of-range', field: 'total' }),
    );
  });

  it('rounds the smallest positive total up to one millisecond', () => {
    expect(estimateEta({ ...base, total: Number.MIN_VALUE }, NOW)).toMatchObject({ durationMs: 1, duration: '0.001s' });
  });
});
