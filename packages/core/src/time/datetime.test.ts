import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { ToolError } from '../errors.ts';
import { convertDate, type DateFormat, type DateFormats } from './datetime.ts';
import { parseInstant } from './instant.ts';

const NOW = new Date('2026-11-18T12:34:56.789Z');
const run = (value: string, from: DateFormat | 'auto' = 'auto') => convertDate({ value, from }, NOW);
const full: DateFormats = {
  detected: 'iso',
  iso: '2026-11-18T12:34:56.789Z',
  iso9075: '2026-11-18 12:34:56',
  rfc7231: 'Wed, 18 Nov 2026 12:34:56 GMT',
  unixSeconds: 1_795_005_296,
  unixMs: 1_795_005_296_789,
  objectId: '6afd9b700000000000000000',
  excel: 46_344.524268,
};

describe('convertDate', () => {
  test('every format, and the empty value', () => {
    expect(run('2026-11-18T12:34:56.789Z')).toEqual(full);
    expect(run('  ')).toEqual({ ...full, detected: 'now' });
    expect(run('', 'excel')).toMatchObject({ detected: 'now' });
  });

  test.each([
    ['2026-11-18T13:34:56.789+01:00', 'iso'],
    ['2026-11-18 12:34:56.789', 'iso'],
    ['1795005296789', 'unix-ms'],
    ['1795005296789000', 'unix-us'],
    ['1795005296789000000', 'unix-ns'],
    ['1795005296.789999999', 'unix-s'],
  ])('%j is read as %s', (value, detected) => {
    expect(run(value)).toEqual({ ...full, detected });
  });

  test('other spellings', () => {
    expect(run('1795005296')).toMatchObject({ detected: 'unix-s', iso: '2026-11-18T12:34:56.000Z' });
    expect(run('2026-11-18')).toMatchObject({ iso: '2026-11-18T00:00:00.000Z' });
    expect(run('2026-11-18T12:34')).toMatchObject({ iso: '2026-11-18T12:34:00.000Z' });
    expect(run('Wed, 18 Nov 2026 12:34:56 GMT')).toMatchObject({ detected: 'rfc7231', unixSeconds: 1_795_005_296 });
    expect(run('6afd9b70aaaaaaaaaaaaaaaa')).toMatchObject({ detected: 'objectid', iso: '2026-11-18T12:34:56.000Z' });
    expect(run('45351', 'excel')).toMatchObject({ detected: 'excel', iso: '2024-02-29T00:00:00.000Z', excel: 45_351 });
    expect(run('-1')).toMatchObject({ iso: '1969-12-31T23:59:59.000Z', objectId: '' });
    expect(run('-0.5', 'unix-s')).toMatchObject({ unixMs: -500, unixSeconds: -1 });
    expect(run('1899-12-31')).toMatchObject({ excel: null });
    // The spec's regression case: 16 digits are microseconds, not a float to be rounded.
    expect(run('1700000000123456')).toMatchObject({ detected: 'unix-us', iso: '2023-11-14T22:13:20.123Z' });
  });

  test('sub-millisecond digits are dropped, toward the past for negative values', () => {
    expect(run('1.0009', 'unix-s')).toMatchObject({ unixMs: 1_000 });
    expect(run('-0.0005', 'unix-s')).toMatchObject({ unixMs: -1 });
    expect(run('-1', 'unix-us')).toMatchObject({ unixMs: -1 });
  });

  test('digit counts decide the unit in auto mode', () => {
    expect(run('12345678901')).toMatchObject({ detected: 'unix-s' });
    expect(run('123456789012')).toMatchObject({ detected: 'unix-ms' });
    expect(run('12345678901234')).toMatchObject({ detected: 'unix-ms' });
    expect(run('123456789012345')).toMatchObject({ detected: 'unix-us' });
    expect(run('12345678901234567')).toMatchObject({ detected: 'unix-us' });
    expect(run('123456789012345678')).toMatchObject({ detected: 'unix-ns' });
    expect(run('12345678901234567890')).toMatchObject({ detected: 'unix-ns' });
  });

  test('the objectId is empty after the four bytes run out, and the boundary is exact', () => {
    expect(run('2106-02-07T06:28:15Z').objectId).toBe('ffffffff0000000000000000');
    expect(run('2106-02-07T06:28:16Z').objectId).toBe('');
  });

  test('the excel range', () => {
    expect(run('61', 'excel')).toMatchObject({ iso: '1900-03-01T00:00:00.000Z', excel: 61 });
    expect(run('2958465.999999', 'excel')).toMatchObject({ iso: '9999-12-31T23:59:59.913Z' });
    expect(() => run('2958466', 'excel')).toThrow(expect.objectContaining({ code: 'out-of-range' }));
    expect(() => run('2958465.9999995', 'excel')).toThrow(expect.objectContaining({ code: 'out-of-range' }));
    expect(() => run('-5', 'excel')).toThrow(expect.objectContaining({ code: 'invalid-date' }));
  });

  test('the instant range ends are accepted', () => {
    expect(run('0001-01-01T00:00:00Z').iso).toBe('0001-01-01T00:00:00.000Z');
    expect(run('9999-12-31T23:59:59.999Z').iso).toBe('9999-12-31T23:59:59.999Z');
    expect(() => run('9999-12-31T23:59:59.999-01:00')).toThrow(expect.objectContaining({ code: 'out-of-range' }));
  });

  test.each([
    ['2026-02-30', 'invalid-date'],
    ['2026-11-18T25:00', 'invalid-date'],
    ['2026-11-18T12:34:56+25:00', 'invalid-date'],
    ['2026-1-8', 'invalid-date'],
    ['Thu, 18 Nov 2026 12:34:56 GMT', 'invalid-date'],
    ['tomorrow', 'invalid-date'],
    ['1e3', 'invalid-date'],
    ['0000-01-01', 'out-of-range'],
    ['999999999999999999999', 'invalid-date'],
    ['-62135596801', 'out-of-range'],
  ])('%j is refused with %s', (value, code) => {
    expect(() => run(value)).toThrow(expect.objectContaining({ code, field: 'value' }));
  });

  test('a chosen format is not second-guessed', () => {
    expect(() => run('60', 'excel')).toThrow(expect.objectContaining({ code: 'out-of-range' }));
    expect(() => run('2026-11-18', 'unix-s')).toThrow(expect.objectContaining({ code: 'invalid-date' }));
    // 13 digits would be milliseconds in auto; as seconds they are the year 56,884.
    expect(() => run('1795005296789', 'unix-s')).toThrow(expect.objectContaining({ code: 'out-of-range' }));
    expect(() => run('253402300800', 'unix-s')).toThrow(expect.objectContaining({ code: 'out-of-range' })); // 10000-01-01
  });

  // The RFC 7231 and ObjectId readers are tried by their shape, so a right shape with a wrong content, and a chosen
  // format with the wrong shape, are the two ways to reach their refusals.
  test.each([
    ['Wed, 18 Foo 2026 12:34:56 GMT', 'auto'],
    ['Wed, 18 Foo 2026 12:34:56 GMT', 'rfc7231'],
    ['2026-11-18T12:34:56Z', 'rfc7231'],
    ['Wed, 18 Nov 2026 12:34:56', 'rfc7231'],
    ['6afd9b70', 'objectid'],
    ['6afd9b700000000000000000ff', 'objectid'],
    ['6afd9b70000000000000000g', 'objectid'],
  ] as const)('%j read as %s is invalid-date', (value, from) => {
    expect(() => run(value, from)).toThrow(expect.objectContaining({ code: 'invalid-date', field: 'value' }));
  });

  test('errors never quote the input', () => {
    // Read the message off the error: a negated matcher inside toThrow is run against the Error object and proves nothing.
    const failure = (value: string): ToolError => {
      try {
        run(value);
      } catch (error) {
        if (error instanceof ToolError) return error;
      }
      throw new Error('the input was accepted');
    };
    for (const value of ['secret-input-xyz', '2026-02-30', '99999999999999999999999']) {
      expect(failure(value).message).not.toContain(value);
    }
  });

  test('integers of milliseconds survive a round trip through the text forms', () => {
    fc.assert(
      fc.property(fc.integer({ min: -62_135_596_800_000, max: 253_402_300_799_999 }), (ms) => {
        const out = run(String(ms), 'unix-ms');
        expect(run(out.iso).unixMs).toBe(ms);
        expect(run(out.rfc7231).unixMs).toBe(Math.floor(ms / 1000) * 1000);
      }),
    );
  });
});

describe('parseInstant', () => {
  test('reads dates, times and offsets, and treats no offset as UTC', () => {
    expect(parseInstant('2026-11-18', 'at').toISOString()).toBe('2026-11-18T00:00:00.000Z');
    expect(parseInstant('2026-11-18 01:02:03.123456789', 'at').toISOString()).toBe('2026-11-18T01:02:03.123Z');
    expect(parseInstant('2026-11-18T01:02:03-05:30', 'at').toISOString()).toBe('2026-11-18T06:32:03.000Z');
    expect(parseInstant('0050-06-01', 'at').toISOString()).toBe('0050-06-01T00:00:00.000Z');
  });

  test('reports the field it was given', () => {
    expect(() => parseInstant('nope', 'since')).toThrow(
      expect.objectContaining({ code: 'invalid-date', field: 'since' }),
    );
    expect(() => parseInstant('0000-01-01', 'since')).toThrow(
      expect.objectContaining({ code: 'out-of-range', field: 'since' }),
    );
  });
});
