import { describe, expect, test } from 'vitest';
import { listHttpStatus } from './httpStatus.ts';

const CATEGORIES = ['informational', 'success', 'redirection', 'client-error', 'server-error'];

describe('listHttpStatus', () => {
  test('lists the 62 assigned codes in ascending order', () => {
    const all = listHttpStatus('');
    expect(all).toHaveLength(62);
    expect(all.map((entry) => entry.code)).toEqual([...all.map((entry) => entry.code)].sort((a, b) => a - b));
    expect(new Set(all.map((entry) => entry.code)).size).toBe(62);
  });

  test('holds exactly the registered codes', () => {
    const expected = [
      ...[100, 101, 102, 103],
      ...[200, 201, 202, 203, 204, 205, 206, 207, 208, 226],
      ...[300, 301, 302, 303, 304, 305, 307, 308],
      ...Array.from({ length: 19 }, (_, i) => 400 + i),
      ...[421, 422, 423, 424, 425, 426, 428, 429, 431, 451],
      ...[500, 501, 502, 503, 504, 505, 506, 507, 508, 510, 511],
    ];
    expect(listHttpStatus('').map((entry) => entry.code)).toEqual(expected);
  });

  test('matches a code, a name or a description, ignoring case', () => {
    expect(listHttpStatus('404')[0]).toMatchObject({ code: 404, name: 'Not Found', category: 'client-error' });
    expect(listHttpStatus('TEAPOT').map((entry) => entry.code)).toEqual([418]);
    expect(listHttpStatus('  teapot ').map((entry) => entry.code)).toEqual([418]);
    expect(listHttpStatus('zzzz')).toEqual([]);
    expect(listHttpStatus('gateway').map((entry) => entry.code)).toEqual(expect.arrayContaining([502, 504]));
    expect(listHttpStatus('50').every((entry) => entry.code >= 500 || /50/.test(entry.description + entry.name))).toBe(
      true,
    );
  });

  test('uses the registry reason phrases', () => {
    const name = (code: number) => listHttpStatus(String(code)).find((entry) => entry.code === code)?.name;
    expect(name(418)).toBe("I'm a teapot");
    expect(name(413)).toBe('Content Too Large');
    expect(name(422)).toBe('Unprocessable Content');
    expect(name(414)).toBe('URI Too Long');
  });

  test('each entry has a category matching its first digit and a short one-sentence description', () => {
    for (const entry of listHttpStatus('')) {
      expect(entry.description.length, String(entry.code)).toBeLessThanOrEqual(160);
      expect(entry.description.length, String(entry.code)).toBeGreaterThan(20);
      expect(CATEGORIES.indexOf(entry.category) + 1, String(entry.code)).toBe(Math.floor(entry.code / 100));
    }
  });
});
