import { describe, expect, it } from 'vitest';
import { createDefaultDeps, createFixedDeps } from './deps.ts';

describe('createFixedDeps', () => {
  it('is deterministic per seed', () => {
    const a = createFixedDeps({ seed: 1 }).randomBytes(8);
    const b = createFixedDeps({ seed: 1 }).randomBytes(8);
    const c = createFixedDeps({ seed: 2 }).randomBytes(8);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    expect(a).toHaveLength(8);
  });

  it('advances the stream between calls', () => {
    const deps = createFixedDeps();
    expect(deps.randomBytes(8)).not.toEqual(deps.randomBytes(8));
  });

  it('returns the given date, defaulting to a fixed one', () => {
    const date = new Date('2030-05-06T07:08:09.000Z');
    expect(createFixedDeps({ now: date }).now()).toEqual(date);
    expect(createFixedDeps().now().toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });

  it('passes the dns resolver through', () => {
    const dns = { resolve: () => Promise.resolve([]) };
    expect(createFixedDeps({ dns }).dns).toBe(dns);
    expect(createFixedDeps().dns).toBeUndefined();
  });
});

describe('createDefaultDeps', () => {
  it('provides real time and random bytes, including lengths over the 65536 byte limit', () => {
    const deps = createDefaultDeps();
    expect(Math.abs(deps.now().getTime() - Date.now())).toBeLessThan(5000);
    expect(deps.randomBytes(16)).toHaveLength(16);
    const big = deps.randomBytes(200_000);
    expect(big).toHaveLength(200_000);
    expect(big.some((b) => b !== 0)).toBe(true);
  });

  it('lets extra override', () => {
    const fixed = new Date(0);
    expect(createDefaultDeps({ now: () => fixed }).now()).toBe(fixed);
  });
});
