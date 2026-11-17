// The fixed locale keeps cluster boundaries identical on every host.
const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });

/** The user-perceived characters of a text; lengths shown to a user are counted in these, not in code units. */
export function graphemes(text: string): string[] {
  return Array.from(segmenter.segment(text), (part) => part.segment);
}
