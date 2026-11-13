// The one copy of the licence policy. Used by the bundler's licence file (licenses.ts, inside the image build) and by
// `pnpm licenses:check` (scripts/check-licenses.ts), so the two cannot disagree. Erasable TypeScript, no imports.

export const ALLOWED_LICENSES: readonly string[] = [
  'MIT',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Apache-2.0',
  '0BSD',
  'CC0-1.0',
  'BlueOak-1.0.0',
  'Unlicense',
];

const ALLOWED = new Set(ALLOWED_LICENSES);

/**
 * SPDX expressions: `A OR B` passes when one side does, `A AND B` only when both do, AND binds tighter than OR and
 * parentheses group. `WITH` exceptions are refused on purpose: an exception changes the terms, so a human decides.
 * Anything this parser does not understand is refused rather than guessed at.
 */
export function isAllowedLicense(expression: string): boolean {
  const tokens = expression.match(/\(|\)|[^\s()]+/g) ?? [];
  let position = 0;

  // A parse failure is a refusal, never an exception: this runs on untrusted package metadata.
  const fail = Symbol('malformed');
  const parseOr = (): boolean | typeof fail => {
    let result = parseAnd();
    while (result !== fail && tokens[position] === 'OR') {
      position += 1;
      const right = parseAnd();
      result = right === fail ? fail : result || right;
    }
    return result;
  };
  const parseAnd = (): boolean | typeof fail => {
    let result = parseAtom();
    while (result !== fail && tokens[position] === 'AND') {
      position += 1;
      const right = parseAtom();
      result = right === fail ? fail : result && right;
    }
    return result;
  };
  const parseAtom = (): boolean | typeof fail => {
    const token = tokens[position];
    if (token === undefined || token === ')' || token === 'AND' || token === 'OR' || token === 'WITH') return fail;
    position += 1;
    if (token === '(') {
      const inner = parseOr();
      if (inner === fail || tokens[position] !== ')') return fail;
      position += 1;
      return inner;
    }
    // `MIT WITH x` leaves a stray WITH token behind, which the final check below turns into a refusal.
    return ALLOWED.has(token);
  };

  const result = parseOr();
  return result !== fail && position === tokens.length && result;
}
