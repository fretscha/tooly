import { describe, expect, test } from 'vitest';
import { testRegex, type RegexFlag } from './regex.ts';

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
});
