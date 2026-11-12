import * as v from 'valibot';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listStoredKeys, readStored, removeStored, writeStored } from './storage.ts';

const slugs = v.array(v.string());

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('readStored', () => {
  it('returns the stored value when it matches the schema', () => {
    localStorage.setItem('tooly:favorites', '["codec","jwt"]');
    expect(readStored('tooly:favorites', slugs, [])).toEqual(['codec', 'jwt']);
  });

  it('falls back when the key is missing', () => {
    expect(readStored('tooly:favorites', slugs, ['x'])).toEqual(['x']);
  });

  it('falls back on invalid JSON', () => {
    localStorage.setItem('tooly:favorites', '{not json');
    expect(readStored('tooly:favorites', slugs, [])).toEqual([]);
  });

  it('falls back on valid JSON with the wrong shape', () => {
    localStorage.setItem('tooly:favorites', '{"a":1}');
    expect(readStored('tooly:favorites', slugs, [])).toEqual([]);
  });

  it('falls back when storage access throws', () => {
    localStorage.setItem('tooly:favorites', '["codec"]');
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    expect(readStored('tooly:favorites', slugs, [])).toEqual([]);
  });

  it('falls back when the localStorage getter itself throws', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    expect(readStored('tooly:favorites', slugs, [])).toEqual([]);
  });
});

describe('writeStored', () => {
  it('stores JSON and reports success', () => {
    expect(writeStored('tooly:theme', 'dark')).toBe(true);
    expect(localStorage.getItem('tooly:theme')).toBe('"dark"');
  });

  it('returns false when the quota is exceeded', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(writeStored('k', 1)).toBe(false);
  });

  it('returns false for values JSON cannot represent', () => {
    expect(writeStored('tooly:x', undefined)).toBe(false);
    const cyclic: Record<string, unknown> = {};
    cyclic['self'] = cyclic;
    expect(writeStored('tooly:x', cyclic)).toBe(false);
    expect(localStorage.getItem('tooly:x')).toBeNull();
  });
});

describe('removeStored', () => {
  it('removes a key and tolerates blocked storage', () => {
    localStorage.setItem('tooly:theme', '"dark"');
    expect(removeStored('tooly:theme')).toBe(true);
    expect(localStorage.getItem('tooly:theme')).toBeNull();
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    expect(removeStored('tooly:theme')).toBe(false);
  });
});

describe('listStoredKeys', () => {
  it('lists only keys with the prefix, sorted', () => {
    localStorage.setItem('tooly:b', '1');
    localStorage.setItem('other', '1');
    localStorage.setItem('tooly:a', '1');
    expect(listStoredKeys('tooly:')).toEqual(['tooly:a', 'tooly:b']);
  });

  it('returns an empty list when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'key').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    localStorage.setItem('tooly:a', '1');
    expect(listStoredKeys('tooly:')).toEqual([]);
  });
});
