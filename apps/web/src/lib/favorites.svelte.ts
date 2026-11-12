import * as v from 'valibot';
import { readStored, writeStored } from './storage.ts';

export const FAVORITES_KEY = 'tooly:favorites';
export const MAX_FAVORITES = 200;

const SlugList = v.array(v.string());

export interface Favorites {
  readonly slugs: string[];
  toggle(slug: string): void;
  has(slug: string): boolean;
}

/**
 * Favorites as Svelte 5 rune state (this file is a .svelte.ts module so `$state` compiles). Stored slugs are
 * cleaned on every read: duplicates and slugs of tools that no longer exist are dropped, so a stale or edited
 * value cannot render dead links.
 */
export function createFavorites(options: { knownSlugs: readonly string[]; key?: string }): Favorites & {
  destroy(): void;
} {
  const key = options.key ?? FAVORITES_KEY;
  // Plain Sets on purpose: lookup tables that are never rendered, so Svelte's reactive SvelteSet adds nothing.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const known = new Set(options.knownSlugs);

  const clean = (slugs: readonly string[]): string[] =>
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    [...new Set(slugs)].filter((slug) => known.has(slug)).slice(0, MAX_FAVORITES);
  const read = (): string[] => clean(readStored(key, SlugList, []));

  let slugs = $state(read());

  // Other tabs write the same key; the storage event (key null = storage cleared) keeps this tab in step.
  const onStorage = (event: StorageEvent): void => {
    if (event.key === key || event.key === null) slugs = read();
  };
  const target = typeof window === 'undefined' ? undefined : window;
  target?.addEventListener('storage', onStorage);

  return {
    get slugs() {
      return slugs;
    },
    has: (slug) => slugs.includes(slug),
    toggle(slug) {
      if (!known.has(slug)) return;
      const next = slugs.includes(slug) ? slugs.filter((s) => s !== slug) : clean([...slugs, slug]);
      slugs = next;
      // A failed write (quota, blocked storage) keeps the in-memory state for this page; storage logs why.
      writeStored(key, next);
    },
    destroy() {
      target?.removeEventListener('storage', onStorage);
    },
  };
}

/** Shared by every island on the page; the slugs come from the registry at build time. */
export const favorites: Favorites = createFavorites({ knownSlugs: __TOOLY_TOOL_SLUGS__ });
