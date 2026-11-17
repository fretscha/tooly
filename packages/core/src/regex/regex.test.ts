import { describe, expect, test } from 'vitest';
import { MAX_WRITTEN_LENGTH } from '../format/limits.ts';
import { testRegex, type RegexFlag } from './regex.ts';

// The shared wording of assertWithinLimit: no tool carries its own output-too-large text.
const SHARED_TOO_LARGE = `The result would be longer than the limit of ${String(MAX_WRITTEN_LENGTH)} characters.`;

const run = (pattern: string, text: string, flags: RegexFlag[] = []) => testRegex({ pattern, flags, text });

describe('testRegex', () => {
  test('matches with numbered and named groups', () => {
    expect(run('(?<y>\\d{4})-(\\d{2})|(x)', '2026-11 x')).toEqual({
      count: 2,
      truncated: false,
      matches: [
        { index: 0, end: 7, text: '2026-11', groups: ['2026', '11', null], named: [{ name: 'y', value: '2026' }] },
        { index: 8, end: 9, text: 'x', groups: [null, null, 'x'], named: [{ name: 'y', value: null }] },
      ],
    });
  });

  test('empty matches terminate and step by code point', () => {
    expect(run('a*', 'baa').matches.map((m) => [m.index, m.text])).toEqual([
      [0, ''],
      [1, 'aa'],
      [3, ''],
    ]);
    expect(run('', '👋', ['u']).matches.map((m) => m.index)).toEqual([0, 2]);
    expect(run('', '👋').matches.map((m) => m.index)).toEqual([0, 1, 2]);
    expect(run('x', '').count).toBe(0);
  });

  test('flags', () => {
    expect(run('^b', 'a\nb').count).toBe(0);
    expect(run('^b', 'a\nb', ['m']).count).toBe(1);
    expect(run('A', 'aa', ['i']).count).toBe(2);
    expect(run('a', 'ba', ['y']).count).toBe(0);
    expect(run('a.b', 'a\nb').count).toBe(0);
    expect(run('a.b', 'a\nb', ['s']).count).toBe(1);
    for (const flags of [
      ['u', 'v'],
      ['i', 'i'],
    ] as RegexFlag[][]) {
      expect(() => run('a', 'a', flags)).toThrow(expect.objectContaining({ code: 'invalid-flags', field: 'flags' }));
    }
  });

  test('too many matches are cut, and said so', () => {
    const out = run('a', 'a'.repeat(5_000));
    expect(out).toMatchObject({ count: 1_000, truncated: true });
    expect(out.matches).toHaveLength(1_000);
  });

  test('exactly 1,000 matches are not reported as cut', () => {
    expect(run('a', 'a'.repeat(1_000))).toMatchObject({ count: 1_000, truncated: false });
  });

  test.each(['(', '[a', 'a{2,1}', '(?<n>a)(?<n>b)', '\\'])(
    '%j is an invalid pattern, and the message does not quote it',
    (pattern) => {
      expect(() => run(pattern, 'a')).toThrow(
        expect.objectContaining({
          code: 'invalid-regex',
          field: 'pattern',
          message: 'The pattern is not a valid regular expression.',
        }),
      );
    },
  );

  test('an error message never contains the pattern or the text', () => {
    const secret = 'zq9-secret(';
    let message = '';
    try {
      run(secret, 'text-with-zq9');
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).not.toBe('');
    expect(message).not.toContain('zq9');
  });

  test('the invalid-flags message does not quote the flags', () => {
    expect(() => run('a', 'a', ['i', 'i'])).toThrow(
      expect.objectContaining({ code: 'invalid-flags', message: expect.not.stringContaining('i,i') as unknown }),
    );
  });

  describe('output size', () => {
    test('refuses a result whose group texts would be far over the limit', () => {
      // 1,000 matches, each carrying a group of about 100,000 characters: about 100 million characters.
      expect(() => run('(?=(.*))', 'a'.repeat(100_000))).toThrow(
        expect.objectContaining({
          code: 'output-too-large',
          message: expect.not.stringContaining('aaaa') as unknown,
        }),
      );
      expect(() => run('(?=(.*))', 'a'.repeat(100_000))).toThrow(
        expect.objectContaining({ message: SHARED_TOO_LARGE }),
      );
    });

    test('refuses nested groups that repeat one long text', () => {
      const pattern = `${'('.repeat(200)}.*${')'.repeat(200)}`;
      expect(() => run(pattern, 'a'.repeat(100_000))).toThrow(expect.objectContaining({ code: 'output-too-large' }));
    });

    test('counts a named group twice, as the result lists it by number and by name', () => {
      // 100 groups of 100,000 characters are 10 million characters once and 20 million twice.
      const nested = `${Array.from({ length: 100 }, (_, i) => `(?<n${String(i)}>`).join('')}.*${')'.repeat(100)}`;
      expect(() => run(nested, 'a'.repeat(100_000))).toThrow(expect.objectContaining({ code: 'output-too-large' }));
    });

    test('still returns a large result that is under the limit', () => {
      const out = run('(?=(.*))', 'a'.repeat(15_000));
      expect(out.count).toBe(1_000);
      expect(out.truncated).toBe(true);
    });
  });
});
