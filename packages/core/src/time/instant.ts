import { ToolError } from '../errors.ts';

export const MIN_MS = -62_135_596_800_000; // 0001-01-01T00:00:00.000Z
export const MAX_MS = 253_402_300_799_999; // 9999-12-31T23:59:59.999Z

const INVALID = 'The value is not a valid date.';
const OUT_OF_RANGE = 'The date is outside the years 1 to 9999.';

// Exported so every tool that reads or computes a date reports these two codes with the same text.
export const invalidDateError = (field: string): ToolError => new ToolError('invalid-date', INVALID, { field });
export const outOfRangeError = (field: string): ToolError => new ToolError('out-of-range', OUT_OF_RANGE, { field });

// Anchored patterns instead of Date.parse: its accepted spellings differ between engines and it guesses.
const ISO =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(?:(Z)|([+-])(\d{2}):(\d{2}))?)?$/;

/** The text as an instant, or `undefined` when it is not shaped like an ISO date. A date that does not exist throws. */
export function readInstant(text: string, field: string): Date | undefined {
  const match = ISO.exec(text);
  if (match === null) return undefined;
  const [, y, mo, d, h = '0', mi = '0', s = '0', fraction = '', , sign, oh = '0', om = '0'] = match;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  const hour = Number(h);
  const minute = Number(mi);
  const second = Number(s);
  const offsetMinutes = (sign === '-' ? -1 : 1) * (Number(oh) * 60 + Number(om));
  if (hour > 23 || minute > 59 || second > 59 || Number(oh) > 23 || Number(om) > 59) {
    throw invalidDateError(field);
  }
  const date = new Date(0);
  // setUTCFullYear, not Date.UTC: the latter maps the years 0 to 99 to 1900 to 1999.
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, Number(fraction.slice(0, 3).padEnd(3, '0')));
  // A date that does not exist (February 30th) rolls over; reading the parts back tells.
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw invalidDateError(field);
  }
  const ms = date.getTime() - offsetMinutes * 60_000;
  if (ms < MIN_MS || ms > MAX_MS) throw outOfRangeError(field);
  return new Date(ms);
}

/** Reads `YYYY-MM-DD`, or date and time separated by `T` or one space, with seconds and up to nine fraction digits
 *  optional, and `Z` or `±HH:MM` optional (none means UTC). Throws invalid-date or out-of-range on `field`. */
export function parseInstant(text: string, field: string): Date {
  const instant = readInstant(text, field);
  if (instant === undefined) throw invalidDateError(field);
  return instant;
}
