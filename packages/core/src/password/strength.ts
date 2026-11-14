import type { ZxcvbnFactory } from '@zxcvbn-ts/core';

export type PasswordStrength = {
  score: number;
  guessesLog10: number;
  crackTimeSeconds: number;
  length: number;
  warning: string;
  suggestions: string[];
};

// Same number as the schema's maxLength, so the library never silently looks at fewer characters than the form allows.
export const STRENGTH_MAX_LENGTH = 256;

// The dictionaries are several megabytes, so they live in their own chunks and are read once per worker. A failed
// load is not cached, otherwise one transient chunk error would break the tool until the page is reloaded.
let checker: Promise<ZxcvbnFactory> | undefined;

async function createChecker(): Promise<ZxcvbnFactory> {
  const [{ ZxcvbnFactory }, common, en] = await Promise.all([
    import('@zxcvbn-ts/core'),
    import('@zxcvbn-ts/language-common'),
    import('@zxcvbn-ts/language-en'),
  ]);
  return new ZxcvbnFactory({
    dictionary: { ...common.dictionary, ...en.dictionary },
    graphs: common.adjacencyGraphs,
    translations: en.translations,
    maxLength: STRENGTH_MAX_LENGTH,
  });
}

function getChecker(): Promise<ZxcvbnFactory> {
  checker ??= createChecker().catch((error: unknown) => {
    checker = undefined;
    throw error;
  });
  return checker;
}

// Number.MAX_VALUE instead of Infinity keeps the result representable as JSON.
function finite(value: number): number {
  return Number.isFinite(value) ? Math.min(value, Number.MAX_VALUE) : Number.MAX_VALUE;
}

/**
 * Estimates how guessable a password is. Only numbers and the library's generic advice texts are passed on: the raw
 * result also carries the password and the matched tokens, which must never leave this function.
 */
export async function analysePassword(input: { password: string }): Promise<PasswordStrength> {
  const zxcvbn = await getChecker();
  const result = zxcvbn.check(input.password);
  return {
    score: result.score,
    guessesLog10: finite(result.guessesLog10),
    // 10,000 guesses per second: the library's figure for an attacker holding a slow-hash database offline.
    crackTimeSeconds: finite(result.crackTimes.offlineSlowHashingXPerSecond.seconds),
    length: Array.from(input.password).length,
    warning: result.feedback.warning ?? '',
    suggestions: [...result.feedback.suggestions],
  };
}
