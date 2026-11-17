import { graphemes } from './segment.ts';

const WHITE_SPACE = /^\s+$/u;

/** Replaces every character except the first `keepFirst` and the last `keepLast` with `*`, counted in clusters. */
export function obfuscate(input: { text: string; keepFirst: number; keepLast: number; keepSpaces: boolean }): string {
  const clusters = graphemes(input.text);
  const hiddenEnd = clusters.length - input.keepLast;
  return clusters
    .map((cluster, index) => {
      const hidden = index >= input.keepFirst && index < hiddenEnd;
      return hidden && !(input.keepSpaces && WHITE_SPACE.test(cluster)) ? '*' : cluster;
    })
    .join('');
}
