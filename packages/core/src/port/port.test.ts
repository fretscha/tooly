import { describe, expect, test } from 'vitest';
import { ToolError } from '../errors.ts';
import { seededSource } from '../testSupport.ts';
import { randomPort } from './port.ts';

describe('randomPort', () => {
  test('stays inside the range and reaches every value', () => {
    const source = seededSource();
    const seen = new Set<number>();
    for (let i = 0; i < 2_000; i++) seen.add(randomPort({ min: 8000, max: 8003 }, source));
    expect([...seen].sort((a, b) => a - b)).toEqual([8000, 8001, 8002, 8003]);
  });

  test('a one-port range returns that port', () => {
    expect(randomPort({ min: 443, max: 443 }, seededSource())).toBe(443);
  });

  test('the same seed gives the same port', () => {
    const range = { min: 1024, max: 65_535 };
    expect(randomPort(range, seededSource(5))).toBe(randomPort(range, seededSource(5)));
  });

  test('min above max is an invalid-range error on max', () => {
    try {
      randomPort({ min: 9000, max: 8000 }, seededSource());
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ToolError);
      expect(error).toMatchObject({ code: 'invalid-range', field: 'max' });
    }
  });
});
