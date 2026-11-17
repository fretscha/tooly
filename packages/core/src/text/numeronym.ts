import { graphemes } from './segment.ts';

// Marks and digits belong to a word so that a decomposed accent or a number is never torn from its letter.
const WORD = /[\p{L}\p{M}\p{N}]+/gu;

/** Words of four or more characters become first, count of the ones between, last (internationalization is i18n). */
export function numeronym(text: string): string {
  return text.replace(WORD, (word) => {
    const clusters = graphemes(word);
    const first = clusters[0];
    const last = clusters[clusters.length - 1];
    if (clusters.length < 4 || first === undefined || last === undefined) return word;
    return `${first}${String(clusters.length - 2)}${last}`;
  });
}
