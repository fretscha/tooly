export interface Emoji {
  emoji: string;
  name: string;
  slug: string;
  /** The slug of the group, which the UI turns into a translated heading. */
  group: string;
}

/**
 * Every word of the query must occur in the name or slug, without regard to case; an empty query keeps all.
 * The order of the data is kept.
 */
export function searchEmoji(all: readonly Emoji[], query: string): Emoji[] {
  const words = query.toLowerCase().split(/\s+/u).filter(Boolean);
  if (words.length === 0) return [...all];
  // Plain substring tests, never a pattern built from the query, so no input can make a search expensive or throw.
  return all.filter((entry) => {
    const haystack = `${entry.name} ${entry.slug}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

/** `U+1F44D U+1F3FD` for each code point. */
export function codePoints(emoji: string): string {
  // Array.from walks code points, not UTF-16 units, so an emoji outside the basic plane is one entry.
  return Array.from(
    emoji,
    (char) => `U+${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`,
  ).join(' ');
}
