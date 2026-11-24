import { ToolError } from '../errors.ts';
import { MAX_CMS_BYTES, MAX_DICT_SCAN_BYTES, MAX_GAP_BYTES, MAX_PDF_BYTES, MAX_SIGNATURES } from './limits.ts';

export interface RawSignature {
  /** Order of appearance in the file, from 1. */
  index: number;
  /**
   * The /SubFilter name without the slash, or '' when none is found in the same dictionary, when the look-around ran
   * out of its work budget, or when `problem` is 'bad-range'.
   */
  subFilter: string;
  /** The two signed ranges as [start, end) pairs, or null when the ranges are unusable. */
  ranges: readonly [readonly [number, number], readonly [number, number]] | null;
  /**
   * The DER or BER bytes from the gap; null when the gap is not one hex string. For a definite-length blob the
   * trailing zero padding is removed (exactly header plus length). An indefinite-length blob keeps every decoded
   * byte, padding included: its inner end-of-contents pairs cannot be told from padding without a parse.
   */
  cms: Uint8Array | null;
  /** Why ranges or cms is null: 'bad-range' | 'bad-contents' | 'contents-too-large'; '' when both are set. */
  problem: '' | 'bad-range' | 'bad-contents' | 'contents-too-large';
  coversWholeFile: boolean;
  /** Bytes of the file after the end of the second range; 0 when ranges is null. */
  bytesAfter: number;
}

type Ranges = NonNullable<RawSignature['ranges']>;

const TOKEN = new TextEncoder().encode('/ByteRange');
const SUB_FILTER = new TextEncoder().encode('/SubFilter');
const MAGIC = new TextEncoder().encode('%PDF-');
const HEADER_WINDOW = 1024;
// The array holds four short numbers; anything that needs more room is not a usable /ByteRange.
const ARRAY_WINDOW = 256;

const LT = 0x3c;
const GT = 0x3e;
const SLASH = 0x2f;
const LBRACKET = 0x5b;
const RBRACKET = 0x5d;

const isWhite = (b: number): boolean => b === 0 || b === 9 || b === 10 || b === 12 || b === 13 || b === 32;
const isDelimiter = (b: number): boolean =>
  b === 0x28 ||
  b === 0x29 ||
  b === LT ||
  b === GT ||
  b === LBRACKET ||
  b === RBRACKET ||
  b === 0x7b ||
  b === 0x7d ||
  b === SLASH ||
  b === 0x25;

const inside = (range: readonly [number, number], at: number): boolean => at >= range[0] && at < range[1];

function matchesAt(file: Uint8Array, at: number, needle: Uint8Array): boolean {
  if (at < 0 || at + needle.length > file.length) return false;
  for (let i = 0; i < needle.length; i++) if (file[at + i] !== needle[i]) return false;
  return true;
}

function hexValue(b: number): number {
  if (b >= 0x30 && b <= 0x39) return b - 0x30;
  if (b >= 0x41 && b <= 0x46) return b - 0x41 + 10;
  if (b >= 0x61 && b <= 0x66) return b - 0x61 + 10;
  return -1;
}

/** Parses `[a b c d]` after the token. Digit by digit, so no number above 2^53 - 1 is ever formed. */
function readRanges(file: Uint8Array, from: number): Ranges | null {
  const limit = Math.min(file.length, from + ARRAY_WINDOW);
  let p = from;
  while (p < limit && isWhite(file[p] as number)) p++;
  if (file[p] !== LBRACKET) return null;
  p++;
  const nums: number[] = [];
  for (;;) {
    while (p < limit && isWhite(file[p] as number)) p++;
    if (p >= limit) return null;
    if (file[p] === RBRACKET) break;
    if (nums.length === 4) return null;
    let value = 0;
    let digits = 0;
    while (p < limit) {
      const b = file[p] as number;
      if (isWhite(b) || b === RBRACKET) break;
      if (b < 0x30 || b > 0x39) return null;
      value = value * 10 + (b - 0x30);
      if (value > Number.MAX_SAFE_INTEGER) return null;
      digits++;
      p++;
    }
    if (digits === 0) return null;
    nums.push(value);
  }
  if (nums.length !== 4) return null;
  const [a, b, c, d] = nums as [number, number, number, number];
  // The second range may not start inside the first, and both must lie inside the file.
  if (a !== 0 || c < a + b || c + d > file.length) return null;
  return [
    [a, a + b],
    [c, c + d],
  ];
}

/**
 * Start of the innermost `<<` that encloses `at`, or -1. Every byte looked at costs one unit of `budget.left`, hex
 * strings included, so the whole look-around for one match has a hard bound in bytes.
 */
function dictStart(file: Uint8Array, at: number, budget: { left: number }): number {
  let depth = 0;
  let p = at - 1;
  while (p > 0) {
    if (--budget.left < 0) return -1;
    if (file[p] === GT && file[p - 1] === GT) {
      depth++;
      p -= 2;
    } else if (file[p] === GT) {
      // The end of a hex string such as /Contents, which is far longer than a dictionary's keys: walk back over it.
      p--;
      while (p >= 0 && file[p] !== LT) {
        if (--budget.left < 0) return -1;
        p--;
      }
      p--;
    } else if (file[p] === LT && file[p - 1] === LT) {
      if (depth === 0) return p - 1;
      depth--;
      p -= 2;
    } else {
      p--;
    }
  }
  return -1;
}

function readName(file: Uint8Array, from: number, end: number): string {
  let p = from;
  while (p < end && isWhite(file[p] as number)) p++;
  if (file[p] !== SLASH) return '';
  p++;
  const out: number[] = [];
  while (p < end) {
    const b = file[p] as number;
    if (isWhite(b) || isDelimiter(b)) break;
    if (b === 0x23 && p + 2 < end && hexValue(file[p + 1] as number) >= 0 && hexValue(file[p + 2] as number) >= 0) {
      out.push(hexValue(file[p + 1] as number) * 16 + hexValue(file[p + 2] as number));
      p += 3;
    } else {
      out.push(b);
      p++;
    }
  }
  return new TextDecoder('latin1').decode(Uint8Array.from(out));
}

/**
 * The /SubFilter of the dictionary that holds the /ByteRange token at `at`. Only the dictionary's own level counts,
 * so a neighbouring signature or a nested dictionary cannot lend its value. Hex strings are walked over,
 * because /Contents is far longer than the keys and may sit between them; all of it is paid from one byte budget.
 */
function readSubFilter(file: Uint8Array, at: number): string {
  const budget = { left: MAX_DICT_SCAN_BYTES };
  const start = dictStart(file, at, budget);
  if (start < 0) return '';
  let depth = 0;
  let found = '';
  let seen = false;
  let p = start + 2;
  while (p < file.length) {
    if (--budget.left < 0) return '';
    const b = file[p] as number;
    if (b === LT && file[p + 1] === LT) {
      depth++;
      p += 2;
    } else if (b === GT && file[p + 1] === GT) {
      if (depth === 0) return found;
      depth--;
      p += 2;
    } else if (b === LT) {
      p++;
      while (p < file.length && file[p] !== GT) {
        if (--budget.left < 0) return '';
        p++;
      }
      p++;
    } else if (depth === 0 && !seen && b === SLASH && matchesAt(file, p, SUB_FILTER)) {
      const after = file[p + SUB_FILTER.length];
      if (after === undefined || isWhite(after) || isDelimiter(after)) {
        found = readName(file, p + SUB_FILTER.length, Math.min(file.length, p + SUB_FILTER.length + 256));
        seen = true;
      }
      p += SUB_FILTER.length;
    } else {
      p++;
    }
  }
  return '';
}

type Decoded = { cms: Uint8Array } | { problem: 'bad-contents' | 'contents-too-large' };

/** Reads the outer tag and length of the decoded bytes to drop zero padding. */
function trimPadding(decoded: Uint8Array): Uint8Array | null {
  // A high tag number (low five bits all set) never starts a CMS ContentInfo; refuse rather than guess its length.
  if (decoded.length < 2 || ((decoded[0] as number) & 0x1f) === 0x1f) return null;
  const first = decoded[1] as number;
  if (first === 0x80) {
    // Inner end-of-contents pairs are indistinguishable from padding without a parse, so nothing is cut.
    return decoded[0] === 0 ? null : decoded;
  }
  let length = first;
  let headerLength = 2;
  if (first > 0x80) {
    const count = first & 0x7f;
    if (count > 4 || 2 + count > decoded.length) return null;
    length = 0;
    for (let i = 0; i < count; i++) length = length * 256 + (decoded[2 + i] as number);
    headerLength = 2 + count;
  }
  const total = headerLength + length;
  if (total > decoded.length) return null;
  for (let i = total; i < decoded.length; i++) if (decoded[i] !== 0) return null;
  return decoded.subarray(0, total);
}

function readGap(file: Uint8Array, from: number, to: number): Decoded {
  if (to - from < 2 || file[from] !== LT || file[to - 1] !== GT) return { problem: 'bad-contents' };
  // Fifty matches may share one gap, so the bound is applied before the gap is looked at.
  if (to - from > MAX_GAP_BYTES) return { problem: 'contents-too-large' };
  let digits = 0;
  for (let p = from + 1; p < to - 1; p++) {
    const b = file[p] as number;
    if (hexValue(b) >= 0) {
      digits++;
      if (digits > 2 * MAX_CMS_BYTES) return { problem: 'contents-too-large' };
    } else if (!isWhite(b)) return { problem: 'bad-contents' };
  }
  if (digits === 0 || digits % 2 === 1) return { problem: 'bad-contents' };
  const decoded = new Uint8Array(digits / 2);
  let nibbles = 0;
  let nonZero = false;
  for (let p = from + 1; p < to - 1; p++) {
    const v = hexValue(file[p] as number);
    if (v < 0) continue;
    const i = nibbles >> 1;
    decoded[i] = nibbles % 2 === 0 ? v << 4 : (decoded[i] as number) | v;
    if (v !== 0) nonZero = true;
    nibbles++;
  }
  if (!nonZero) return { problem: 'bad-contents' };
  const cms = trimPadding(decoded);
  return cms ? { cms } : { problem: 'bad-contents' };
}

/**
 * Finds `/ByteRange` tokens in the raw bytes and returns, for each, the signed ranges and the hex string in the gap
 * between them. The gap is the only place a signature can sit without being signed itself, so reading it from the
 * ranges cannot disagree with them. No object tree, no xref, no decompression: a hostile file never gets to steer us.
 */
export function findSignatures(file: Uint8Array): RawSignature[] {
  if (file.length > MAX_PDF_BYTES) {
    throw new ToolError('file-too-large', 'The file is larger than the supported size.', { field: 'data' });
  }
  const head = file.subarray(0, HEADER_WINDOW);
  let isPdf = false;
  for (let i = 0; i + MAGIC.length <= head.length && !isPdf; i++) isPdf = matchesAt(head, i, MAGIC);
  if (!isPdf) throw new ToolError('not-a-pdf', 'The file is not a PDF.', { field: 'data' });

  const found: RawSignature[] = [];
  // Matches may share one gap; decode it once per call (local, so no state outlives the call).
  const gaps = new Map<string, Decoded>();
  let at = 0;
  for (;;) {
    at = file.indexOf(SLASH, at);
    if (at < 0) break;
    const next = file[at + TOKEN.length];
    if (!matchesAt(file, at, TOKEN) || (next !== undefined && !isWhite(next) && !isDelimiter(next))) {
      at++;
      continue;
    }
    if (found.length === MAX_SIGNATURES) {
      throw new ToolError('too-many-signatures', 'The file holds more signatures than can be checked.', {
        field: 'data',
      });
    }
    const tokenAt = at;
    at += TOKEN.length;
    const index = found.length + 1;
    const declared = readRanges(file, at);
    // A token outside the bytes it declares as signed (an appended update reusing old offsets) proves nothing.
    const ranges = declared && (inside(declared[0], tokenAt) || inside(declared[1], tokenAt)) ? declared : null;
    const subFilter = ranges ? readSubFilter(file, tokenAt) : '';
    if (!ranges) {
      found.push({
        index,
        subFilter,
        ranges: null,
        cms: null,
        problem: 'bad-range',
        coversWholeFile: false,
        bytesAfter: 0,
      });
      continue;
    }
    const end = ranges[1][1];
    const base = { index, subFilter, ranges, coversWholeFile: end === file.length, bytesAfter: file.length - end };
    const key = `${String(ranges[0][1])}:${String(ranges[1][0])}`;
    let gap = gaps.get(key);
    if (!gap) {
      gap = readGap(file, ranges[0][1], ranges[1][0]);
      gaps.set(key, gap);
    }
    found.push(
      'cms' in gap ? { ...base, cms: gap.cms.slice(), problem: '' } : { ...base, cms: null, problem: gap.problem },
    );
  }
  return found;
}
