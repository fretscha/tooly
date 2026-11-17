// The fixed locale keeps cluster and word boundaries identical on every host.
const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
const wordSegmenter = new Intl.Segmenter('en', { granularity: 'word' });

/** The user-perceived characters of a text; lengths shown to a user are counted in these, not in code units. */
export function graphemes(text: string): string[] {
  return Array.from(segmenter.segment(text), (part) => part.segment);
}

/** The same clusters as `graphemes`, one at a time, for inputs too large to hold as an array. */
export function* eachGrapheme(text: string): Generator<string> {
  for (const part of segmenter.segment(text)) yield part.segment;
}

/** The word-like segments of a text (letters, digits, ideographs), without spaces and punctuation. */
export function* eachWordLike(text: string): Generator<string> {
  for (const part of wordSegmenter.segment(text)) {
    if (part.isWordLike) yield part.segment;
  }
}

/** How many word-like segments a text has, without keeping them. */
export function countWordLike(text: string): number {
  let count = 0;
  for (const part of wordSegmenter.segment(text)) {
    if (part.isWordLike) count++;
  }
  return count;
}
