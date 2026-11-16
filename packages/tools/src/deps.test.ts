import { describe, expect, it } from 'vitest';
import { createDefaultDeps } from './deps.ts';
import * as toolsIndex from './index.ts';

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

describe('production exports', () => {
  it('keeps the seeded test generator out of the index that the server and the worker load', () => {
    expect(toolsIndex).not.toHaveProperty('createFixedDeps');
    expect(toolsIndex).toHaveProperty('createDefaultDeps');
  });
});
