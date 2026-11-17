// What the match table shows. The result may hold about 16 million characters (1,000 matches whose groups repeat the
// text); rendering all of it on the page's main thread can freeze the tab, so the table shows a bounded part, as
// OutputPane does for long output. The highlight above it shows the text itself, which is at most 100,000 characters.

/** Characters of one match or group shown before it is cut. */
export const VALUE_LIMIT = 500;
/** Characters the whole table shows; about OutputPane's 200 kB preview. */
export const TABLE_BUDGET = 200_000;

export interface TableMatch {
  index: number;
  text: string;
  groups: (string | null)[];
  named: { name: string; value: string | null }[];
}

export interface MatchTable {
  rows: TableMatch[];
  /** Whether any value was shortened or any match left out. */
  cut: boolean;
}

// The fixed locale keeps cluster boundaries identical on every host.
const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });

/** The longest whole-cluster prefix of `text` within `limit` code units; reads only that prefix. */
function prefix(text: string, limit: number): string {
  let end = 0;
  for (const { segment } of segmenter.segment(text)) {
    if (end + segment.length > limit) break;
    end += segment.length;
  }
  return text.slice(0, end);
}

export function matchTable(matches: readonly TableMatch[]): MatchTable {
  let remaining = TABLE_BUDGET;
  let cut = false;
  const show = (value: string): string => {
    const limit = Math.min(VALUE_LIMIT, remaining);
    if (value.length <= limit) {
      remaining -= value.length;
      return value;
    }
    cut = true;
    const shown = prefix(value, limit);
    remaining -= shown.length;
    return `${shown}…`;
  };
  const showNullable = (value: string | null): string | null => (value === null ? null : show(value));

  const rows: TableMatch[] = [];
  for (const match of matches) {
    if (remaining <= 0) {
      cut = true;
      break;
    }
    rows.push({
      index: match.index,
      text: show(match.text),
      groups: match.groups.map(showNullable),
      named: match.named.map(({ name, value }) => ({ name, value: showNullable(value) })),
    });
  }
  return { rows, cut };
}
