import { Generator } from 'lorem-ipsum';
import { assertWithinLimit } from '../format/limits.ts';
import { randomFloat, type RandomSource } from '../random.ts';

export interface LoremInput {
  paragraphs: number;
  sentences: number;
  words: number;
  startWithLorem: boolean;
  asHtml: boolean;
}

const OPENING = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit.';
// How far a sentence may stray from the requested length, so the text does not read as a table.
const WORD_SPREAD = 3;
// The longest word of the library's list ("exercitation") and the space after it.
const LONGEST_WORD = 13;

export function generateLorem(input: LoremInput, source: RandomSource): string {
  const { paragraphs, sentences, words, startWithLorem, asHtml } = input;
  const longestSentence = words + WORD_SPREAD;
  // Checked before anything is built: the product of the three counts is what grows.
  assertWithinLimit(paragraphs * (sentences * (longestSentence * LONGEST_WORD + 2) + 8));

  const generator = new Generator({ random: () => randomFloat(source) });
  const lowest = Math.max(1, words - WORD_SPREAD);
  const sentence = (): string => {
    const text = generator.generateRandomSentence(generator.generateRandomInteger(lowest, longestSentence));
    // The library's list holds "Lorem" with a capital, which belongs only at the start of a sentence.
    return text.charAt(0) + text.slice(1).replaceAll('Lorem', 'lorem');
  };

  const blocks: string[] = [];
  for (let p = 0; p < paragraphs; p += 1) {
    const parts: string[] = [];
    for (let s = 0; s < sentences; s += 1) {
      const first = p === 0 && s === 0 && startWithLorem;
      // The fixed opening replaces the first sentence, but the random draws still happen, so the rest of the text
      // does not depend on the option's value.
      const generated = sentence();
      parts.push(first ? OPENING : generated);
    }
    blocks.push(parts.join(' '));
  }
  return asHtml ? blocks.map((block) => `<p>${block}</p>`).join('\n') : blocks.join('\n\n');
}
