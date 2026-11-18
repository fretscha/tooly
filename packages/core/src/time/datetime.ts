import { ToolError } from '../errors.ts';
import { MAX_MS, MIN_MS, readInstant } from './instant.ts';

export type DateFormat = 'iso' | 'unix-s' | 'unix-ms' | 'unix-us' | 'unix-ns' | 'rfc7231' | 'objectid' | 'excel';

export interface DateFormats {
  detected: DateFormat | 'now';
  iso: string;
  iso9075: string;
  rfc7231: string;
  unixSeconds: number;
  unixMs: number;
  /** The 4-byte timestamp followed by sixteen zeros; empty where four bytes of seconds cannot hold the instant. */
  objectId: string;
  /** Null before 1900-03-01, where Excel's calendar is wrong. */
  excel: number | null;
}

const FIELD = 'value';
const INVALID = 'The value is not a valid date.';
const OUT_OF_RANGE = 'The date is outside the years 1 to 9999.';
const invalid = () => new ToolError('invalid-date', INVALID, { field: FIELD });
const outOfRange = () => new ToolError('out-of-range', OUT_OF_RANGE, { field: FIELD });

const DAY_MS = 86_400_000;
const EXCEL_EPOCH_MS = -2_209_161_600_000; // 1899-12-30, the day Excel's serial 0 stands for
const EXCEL_MIN_SERIAL_MS = -2_203_891_200_000; // 1900-03-01, serial 61
const EXCEL_MAX_SERIAL = 2_958_465_999_999n; // 2,958,465.999999 in millionths of a day
const MAX_OBJECT_ID_SECONDS = 0xffff_ffff;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const INTEGER = /^-?\d+$/;
const SECONDS_WITH_FRACTION = /^(-?)(\d+)\.(\d{1,9})$/;
const EXCEL_SERIAL = /^(\d+)(?:\.(\d+))?$/;
// Only the opening: readInstant checks the rest, so a malformed time is refused rather than tried as an HTTP date.
const ISO_SHAPE = /^\d{4}-\d{2}-\d{2}(?:[T ].*)?$/;
const OBJECT_ID = /^[0-9a-fA-F]{24}$/;
const RFC_7231 = /^([A-Z][a-z]{2}), (\d{2}) ([A-Z][a-z]{2}) (\d{4}) (\d{2}):(\d{2}):(\d{2}) GMT$/;

/** Divides rounding toward negative infinity, so the part below a millisecond is dropped toward the past. */
function floorDiv(value: bigint, divisor: bigint): bigint {
  const quotient = value / divisor;
  return value % divisor !== 0n && value < 0n !== divisor < 0n ? quotient - 1n : quotient;
}

const NS_PER_MS = 1_000_000n;
/** Nanoseconds in one unit, for the integer unix formats. */
const UNIT_NS: Record<'unix-s' | 'unix-ms' | 'unix-us' | 'unix-ns', bigint> = {
  'unix-s': 1_000_000_000n,
  'unix-ms': NS_PER_MS,
  'unix-us': 1_000n,
  'unix-ns': 1n,
};

function fromNanoseconds(ns: bigint): number {
  const ms = floorDiv(ns, NS_PER_MS);
  if (ms < BigInt(MIN_MS) || ms > BigInt(MAX_MS)) throw outOfRange();
  return Number(ms);
}

function readUnix(text: string, format: keyof typeof UNIT_NS): number {
  if (INTEGER.test(text)) return fromNanoseconds(BigInt(text) * UNIT_NS[format]);
  const fractional = format === 'unix-s' ? SECONDS_WITH_FRACTION.exec(text) : null;
  if (fractional === null) throw invalid();
  const [, minus, whole = '', fraction = ''] = fractional;
  const ns = BigInt(whole) * UNIT_NS['unix-s'] + BigInt(fraction.padEnd(9, '0'));
  return fromNanoseconds(minus === '-' ? -ns : ns);
}

function readExcel(text: string): number {
  const match = EXCEL_SERIAL.exec(text);
  if (match === null) throw invalid();
  const [, whole = '', fraction = ''] = match;
  const scale = 10n ** BigInt(fraction.length);
  const serial = BigInt(whole) * scale + BigInt(fraction === '' ? '0' : fraction);
  // Exact comparison against 61 and 2,958,465.999999 days.
  if (serial < 61n * scale || serial * 1_000_000n > EXCEL_MAX_SERIAL * scale) throw outOfRange();
  return Number(floorDiv(serial * BigInt(DAY_MS), scale)) + EXCEL_EPOCH_MS;
}

function readRfc7231(text: string): number | undefined {
  const match = RFC_7231.exec(text);
  if (match === null) return undefined;
  const [, weekday, day, monthName, year, hour, minute, second] = match;
  const month = MONTHS.indexOf(monthName ?? '');
  if (month < 0) return undefined;
  const iso = `${year ?? ''}-${String(month + 1).padStart(2, '0')}-${day ?? ''}T${hour ?? ''}:${minute ?? ''}:${second ?? ''}Z`;
  const instant = readInstant(iso, FIELD);
  if (instant === undefined || WEEKDAYS[instant.getUTCDay()] !== weekday) throw invalid();
  return instant.getTime();
}

function readIso(text: string): number {
  const instant = readInstant(text, FIELD);
  if (instant === undefined) throw invalid();
  return instant.getTime();
}

function readObjectId(text: string): number {
  if (!OBJECT_ID.test(text)) throw invalid();
  return Number.parseInt(text.slice(0, 8), 16) * 1_000;
}

/** Digit counts of the unix units: up to 11 digits are seconds, 12 to 14 milliseconds, 15 to 17 microseconds. */
function unitOfDigits(count: number): keyof typeof UNIT_NS {
  if (count <= 11) return 'unix-s';
  if (count <= 14) return 'unix-ms';
  if (count <= 17) return 'unix-us';
  if (count <= 20) return 'unix-ns';
  throw invalid();
}

function detect(text: string): { format: DateFormat; ms: number } {
  if (INTEGER.test(text)) {
    const format = unitOfDigits(text.replace('-', '').length);
    return { format, ms: readUnix(text, format) };
  }
  if (SECONDS_WITH_FRACTION.test(text)) return { format: 'unix-s', ms: readUnix(text, 'unix-s') };
  if (OBJECT_ID.test(text)) return { format: 'objectid', ms: readObjectId(text) };
  if (ISO_SHAPE.test(text)) return { format: 'iso', ms: readIso(text) };
  const ms = readRfc7231(text);
  if (ms === undefined) throw invalid();
  return { format: 'rfc7231', ms };
}

function read(text: string, format: DateFormat): number {
  switch (format) {
    case 'iso':
      return readIso(text);
    case 'rfc7231': {
      const ms = readRfc7231(text);
      if (ms === undefined) throw invalid();
      return ms;
    }
    case 'objectid':
      return readObjectId(text);
    case 'excel':
      return readExcel(text);
    default:
      return readUnix(text, format);
  }
}

const two = (n: number) => String(n).padStart(2, '0');

function excelSerial(ms: number): number | null {
  if (ms < EXCEL_MIN_SERIAL_MS) return null;
  // Millionths of a day, dropped rather than rounded so the largest instant stays inside the accepted range.
  const micro = floorDiv(BigInt(ms - EXCEL_EPOCH_MS) * 1_000_000n, BigInt(DAY_MS));
  return Number(micro) / 1_000_000;
}

function describeInstant(ms: number, detected: DateFormats['detected']): DateFormats {
  const date = new Date(ms);
  const iso = date.toISOString();
  const unixSeconds = Math.floor(ms / 1_000);
  const rfc7231 = `${WEEKDAYS[date.getUTCDay()] ?? ''}, ${two(date.getUTCDate())} ${MONTHS[date.getUTCMonth()] ?? ''} ${String(
    date.getUTCFullYear(),
  ).padStart(4, '0')} ${two(date.getUTCHours())}:${two(date.getUTCMinutes())}:${two(date.getUTCSeconds())} GMT`;
  return {
    detected,
    iso,
    iso9075: `${iso.slice(0, 10)} ${iso.slice(11, 19)}`,
    rfc7231,
    unixSeconds,
    unixMs: ms,
    objectId:
      unixSeconds < 0 || unixSeconds > MAX_OBJECT_ID_SECONDS
        ? ''
        : `${unixSeconds.toString(16).padStart(8, '0')}${'0'.repeat(16)}`,
    excel: excelSerial(ms),
  };
}

/** `now` is an argument because core never reads the clock. An empty value means `now`, whatever `from` says. */
export function convertDate(input: { value: string; from: DateFormat | 'auto' }, now: Date): DateFormats {
  const text = input.value.trim();
  if (text === '') return describeInstant(now.getTime(), 'now');
  const { format, ms } = input.from === 'auto' ? detect(text) : { format: input.from, ms: read(text, input.from) };
  return describeInstant(ms, format);
}
