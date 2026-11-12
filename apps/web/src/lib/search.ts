import Fuse, { type IFuseOptions } from 'fuse.js';

/** Plain data built from the registry at build time; the browser never loads the manifests themselves. */
export interface SearchEntry {
  slug: string;
  name: string;
  description: string;
  /** Localized category label. */
  category: string;
  keywords: string[];
  modes: string[];
  aliases: string[];
  serverOnly: boolean;
}

export const MAX_QUERY_LENGTH = 100;
export const MAX_RESULTS = 20;

// Names, keywords and legacy slugs are what people type; the description only breaks ties. Field-length
// normalisation stays on so an exact short keyword ("json") beats the same word inside a longer phrase.
const OPTIONS: IFuseOptions<SearchEntry> = {
  keys: [
    { name: 'name', weight: 3 },
    { name: 'slug', weight: 2 },
    { name: 'keywords', weight: 2 },
    { name: 'aliases', weight: 2 },
    { name: 'modes', weight: 1 },
    { name: 'category', weight: 0.5 },
    { name: 'description', weight: 0.5 },
  ],
  threshold: 0.35,
  ignoreLocation: true,
  minMatchCharLength: 2,
  includeScore: true,
};

export function createSearch(tools: SearchEntry[]): (query: string) => SearchEntry[] {
  const fuse = new Fuse(tools, OPTIONS);
  return (query) => {
    const trimmed = query.slice(0, MAX_QUERY_LENGTH).trim();
    if (trimmed === '') return [];
    return fuse.search(trimmed, { limit: MAX_RESULTS }).map((result) => result.item);
  };
}
