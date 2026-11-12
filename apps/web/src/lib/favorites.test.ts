import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FAVORITES_KEY, MAX_FAVORITES, createFavorites, favorites } from './favorites.svelte.ts';

const known = ['codec', 'id', 'jwt', 'format'];

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('createFavorites', () => {
  it('starts empty and toggles a slug on and off, persisting each change', () => {
    const store = createFavorites({ knownSlugs: known });
    expect(store.slugs).toEqual([]);
    store.toggle('jwt');
    expect(store.has('jwt')).toBe(true);
    expect(JSON.parse(localStorage.getItem(FAVORITES_KEY) ?? 'null')).toEqual(['jwt']);
    store.toggle('jwt');
    expect(store.has('jwt')).toBe(false);
    expect(JSON.parse(localStorage.getItem(FAVORITES_KEY) ?? 'null')).toEqual([]);
    store.destroy();
  });

  it('ignores unknown slugs on toggle', () => {
    const store = createFavorites({ knownSlugs: known });
    store.toggle('nope');
    expect(store.slugs).toEqual([]);
    store.destroy();
  });

  it('deduplicates and drops unknown slugs on read', () => {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(['jwt', 'gone', 'jwt', 'codec', 7]));
    const store = createFavorites({ knownSlugs: known });
    // A non-string entry makes the whole value invalid; the schema rejects it rather than guessing.
    expect(store.slugs).toEqual([]);
    store.destroy();

    localStorage.setItem(FAVORITES_KEY, JSON.stringify(['jwt', 'gone', 'jwt', 'codec']));
    const again = createFavorites({ knownSlugs: known });
    expect(again.slugs).toEqual(['jwt', 'codec']);
    again.destroy();
  });

  it('survives corrupted storage', () => {
    localStorage.setItem(FAVORITES_KEY, '{not json');
    const store = createFavorites({ knownSlugs: known });
    expect(store.slugs).toEqual([]);
    store.toggle('codec');
    expect(store.slugs).toEqual(['codec']);
    store.destroy();
  });

  it(`keeps at most ${String(MAX_FAVORITES)} slugs`, () => {
    const many = Array.from({ length: MAX_FAVORITES + 20 }, (_, i) => `tool-${String(i)}`);
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(many));
    const store = createFavorites({ knownSlugs: many });
    expect(store.slugs).toHaveLength(MAX_FAVORITES);
    store.toggle(many[MAX_FAVORITES + 5] ?? '');
    expect(store.slugs).toHaveLength(MAX_FAVORITES);
    store.destroy();
  });

  it('keeps working in memory when storage writes fail', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const store = createFavorites({ knownSlugs: known });
    store.toggle('id');
    expect(store.has('id')).toBe(true);
    store.destroy();
  });

  it('syncs with changes from other tabs through the storage event', () => {
    const store = createFavorites({ knownSlugs: known });
    localStorage.setItem(FAVORITES_KEY, '["format"]');
    window.dispatchEvent(new StorageEvent('storage', { key: FAVORITES_KEY, newValue: '["format"]' }));
    expect(store.slugs).toEqual(['format']);
    // A cleared storage (key null) also resets the list.
    localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    expect(store.slugs).toEqual([]);
    store.destroy();
  });

  it('stops listening after destroy', () => {
    const store = createFavorites({ knownSlugs: known });
    store.destroy();
    localStorage.setItem(FAVORITES_KEY, '["format"]');
    window.dispatchEvent(new StorageEvent('storage', { key: FAVORITES_KEY }));
    expect(store.slugs).toEqual([]);
  });
});

describe('favorites singleton', () => {
  it('uses the tool slugs injected at build time', () => {
    favorites.toggle('codec');
    expect(favorites.has('codec')).toBe(true);
    favorites.toggle('not-a-tool');
    expect(favorites.has('not-a-tool')).toBe(false);
    favorites.toggle('codec');
  });
});
