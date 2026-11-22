import type { Emoji } from './search.ts';

interface GroupedData {
  slug: string;
  emojis: Array<{ emoji: string; name: string; slug: string }>;
}

/**
 * The emoji of the Unicode data, in its order. The data is a dynamic import so only this page's chunk graph holds it
 * (about 1,900 entries); the entries are cut down to what the page shows.
 */
export async function loadEmoji(): Promise<Emoji[]> {
  const { default: groups } = (await import('unicode-emoji-json/data-by-group.json')) as { default: GroupedData[] };
  return groups.flatMap((group) =>
    group.emojis.map(({ emoji, name, slug }) => ({ emoji, name, slug, group: group.slug })),
  );
}
