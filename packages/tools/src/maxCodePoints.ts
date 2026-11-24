import * as v from 'valibot';

/**
 * A string of at most `max` code points. Valibot's `maxLength` counts UTF-16 units, which would refuse an astral
 * character twice over, so this is a check; `maxCodePoints` on the action lets the JSON Schema derivation publish the
 * bound as `maxLength`, which JSON Schema counts in characters.
 */
export function maxCodePoints(max: number, message: string) {
  // An astral character is two units, so a longer string cannot be within the bound and is refused before it is counted.
  const check = v.check((input: string) => input.length <= max * 2 && Array.from(input).length <= max, message);
  return Object.assign(check, { maxCodePoints: max });
}

export function codePointBound(action: unknown): number | undefined {
  const { maxCodePoints: bound } = action as { maxCodePoints?: unknown };
  return typeof bound === 'number' ? bound : undefined;
}
