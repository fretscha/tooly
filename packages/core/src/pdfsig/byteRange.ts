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
   * The DER or BER bytes from the gap; null when the gap is not one hex string or overlaps an earlier, different gap
   * (signature gaps never overlap in a real PDF; such a gap is not read). For a definite-length blob the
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

// Each needle's first byte occurs nowhere else in it; `nextToken` relies on that to read every byte once.
const TOKEN = new TextEncoder().encode('/ByteRange');
const SUB_FILTER = new TextEncoder().encode('/SubFilter');
const MAGIC = new TextEncoder().encode('%PDF-');
const HEADER_WINDOW = 1024;
// The array holds four short numbers; anything that needs more room is not a usable /ByteRange.
const ARRAY_WINDOW = 256;
const NAME_WINDOW = 256;

const LT = 0x3c;
const GT = 0x3e;
const LPAREN = 0x28;
const RPAREN = 0x29;
const BACKSLASH = 0x5c;
const SLASH = 0x2f;
const LBRACKET = 0x5b;
const RBRACKET = 0x5d;

const isWhite = (b: number): boolean => b === 0 || b === 9 || b === 10 || b === 12 || b === 13 || b === 32;
const isDelimiter = (b: number): boolean =>
  b === LPAREN ||
  b === RPAREN ||
  b === LT ||
  b === GT ||
  b === LBRACKET ||
  b === RBRACKET ||
  b === 0x7b ||
  b === 0x7d ||
  b === SLASH ||
  b === 0x25;

const inside = (range: readonly [number, number], at: number): boolean => at >= range[0] && at < range[1];

// Thrown only by Reader and caught only by Reader.bounded; it never leaves this module.
const OUT_OF_ALLOWANCE = new Error('out of allowance');

/**
 * The only way the scan looks at the file. Every byte is paid for where it is read, so a loop cannot read without
 * paying, and a bounded scope (the /SubFilter look-around) stops the moment its allowance is spent.
 */
class Reader {
  /** Bytes read so far in this call. */
  spent = 0;
  // `spent` may not pass this; finite only inside a bounded scope (scopes do not nest). One counter and one compare
  // per byte keep the hot path cheap.
  private limit = Number.POSITIVE_INFINITY;
  private readonly file: Uint8Array;

  constructor(file: Uint8Array) {
    this.file = file;
  }

  get length(): number {
    return this.file.length;
  }

  /** The byte at `i`, or -1 outside the file. */
  at(i: number): number {
    if (++this.spent > this.limit) this.stop();
    return this.file[i] ?? -1;
  }

  /** The first index of `b` in [from, end), or -1; pays for every byte up to and including the one found. */
  find(b: number, from: number, end: number): number {
    const stop = Math.min(end, this.file.length);
    if (from >= stop) return -1;
    // Searching no further than the allowance reaches keeps native work within what is paid for.
    const found = this.file.subarray(from, Math.min(stop, from + this.limit - this.spent)).indexOf(b);
    this.spent += found < 0 ? stop - from : found + 1;
    if (this.spent > this.limit) this.stop();
    return found < 0 ? -1 : from + found;
  }

  /** Runs `scan` with at most `allowance` bytes to read; gives `fallback` when they run out. */
  bounded<T>(allowance: number, fallback: T, scan: () => T): T {
    this.limit = this.spent + allowance;
    try {
      return scan();
    } catch (e) {
      if (e === OUT_OF_ALLOWANCE) return fallback;
      throw e;
    } finally {
      this.limit = Number.POSITIVE_INFINITY;
    }
  }

  // The read that would pass the limit is not made: it is not counted, and the scope ends here.
  private stop(): never {
    this.spent = this.limit;
    throw OUT_OF_ALLOWANCE;
  }
}

/** How many leading bytes of `needle` sit at `at`, comparing from `from`; stops at the first difference. */
function matchLength(r: Reader, at: number, needle: Uint8Array, from: number): number {
  let k = from;
  while (k < needle.length && r.at(at + k) === needle[k]) k++;
  return k;
}

/** Start of the next `needle` in [from, end), or -1. Every byte is read once: see the note on TOKEN. */
function nextToken(r: Reader, needle: Uint8Array, from: number, end: number): number {
  const first = needle[0] as number;
  let s = r.find(first, from, end);
  while (s >= 0 && s + needle.length <= end) {
    let k = 1;
    let b = -1;
    while (k < needle.length) {
      b = r.at(s + k);
      if (b !== needle[k]) break;
      k++;
    }
    if (k === needle.length) return s;
    // The byte that differed was read already; if it starts a new candidate, use it without reading it again.
    s = b === first ? s + k : r.find(first, s + k + 1, end);
  }
  return -1;
}

function hexValue(b: number): number {
  if (b >= 0x30 && b <= 0x39) return b - 0x30;
  if (b >= 0x41 && b <= 0x46) return b - 0x41 + 10;
  if (b >= 0x61 && b <= 0x66) return b - 0x61 + 10;
  return -1;
}

/** Parses `[a b c d]` after the token. Digit by digit, so no number above 2^53 - 1 is ever formed. */
function readRanges(r: Reader, from: number): Ranges | null {
  const limit = Math.min(r.length, from + ARRAY_WINDOW);
  let p = from;
  let b = r.at(p);
  while (p < limit && isWhite(b)) b = r.at(++p);
  if (b !== LBRACKET) return null;
  b = r.at(++p);
  const nums: number[] = [];
  for (;;) {
    while (p < limit && isWhite(b)) b = r.at(++p);
    if (p >= limit) return null;
    if (b === RBRACKET) break;
    if (nums.length === 4) return null;
    let value = 0;
    let digits = 0;
    while (p < limit) {
      if (isWhite(b) || b === RBRACKET) break;
      if (b < 0x30 || b > 0x39) return null;
      value = value * 10 + (b - 0x30);
      if (value > Number.MAX_SAFE_INTEGER) return null;
      digits++;
      b = r.at(++p);
    }
    if (digits === 0) return null;
    nums.push(value);
  }
  if (nums.length !== 4) return null;
  const [a, bLen, c, d] = nums as [number, number, number, number];
  // The second range may not start inside the first, and both must lie inside the file.
  if (a !== 0 || c < a + bLen || c + d > r.length) return null;
  return [
    [a, a + bLen],
    [c, c + d],
  ];
}

/**
 * The `(` that opens the literal string whose `)` is at `close`, or -1. Inside a literal string `<`, `>` and `/` are
 * plain bytes (UTF-16BE text carries them: Cyrillic о is 04 3E), and parentheses nest unless escaped. Read backwards, a
 * parenthesis is escaped when an odd number of backslashes precede it: the byte before that run is not a backslash, so
 * the run pairs up from its start exactly as a forward reader pairs it. Only a string that is not valid PDF (an
 * unescaped unbalanced parenthesis, or a name ending in a backslash right before the string) is matched wrongly.
 */
function literalStart(r: Reader, close: number): number {
  let depth = 1;
  let p = close - 1;
  while (p >= 0) {
    const b = r.at(p);
    if (b !== LPAREN && b !== RPAREN) {
      p--;
      continue;
    }
    let q = p - 1;
    while (q >= 0 && r.at(q) === BACKSLASH) q--;
    if ((p - 1 - q) % 2 === 0) {
      depth += b === RPAREN ? 1 : -1;
      if (depth === 0) return p;
    }
    // The backslashes were read already and are not parentheses.
    p = q;
  }
  return -1;
}

/** The `)` that closes the literal string opened at `open`, or the file length when it is never closed. */
function literalEnd(r: Reader, open: number): number {
  let depth = 1;
  let p = open + 1;
  while (p < r.length) {
    const b = r.at(p);
    if (b === BACKSLASH) {
      // The escaped byte is not read: whatever it is, it neither opens nor closes anything.
      p += 2;
      continue;
    }
    if (b === LPAREN) depth++;
    else if (b === RPAREN && --depth === 0) return p;
    p++;
  }
  return r.length;
}

/** Start of the innermost `<<` that encloses `at`, or -1. */
function dictStart(r: Reader, at: number): number {
  let depth = 0;
  let p = at - 1;
  while (p > 0) {
    const b = r.at(p);
    if (b === GT) {
      const prev = r.at(p - 1);
      if (prev === GT) {
        depth++;
        p -= 2;
        continue;
      }
      // The end of a hex string such as /Contents, which is far longer than a dictionary's keys: walk back over it.
      p--;
      for (let c = prev; p >= 0 && c !== LT; c = r.at(--p));
      p--;
    } else if (b === RPAREN) {
      // The end of a literal string such as /Reason or /Name: walk back over it, brackets inside included.
      const open = literalStart(r, p);
      if (open < 0) return -1;
      p = open - 1;
    } else if (b === LT && r.at(p - 1) === LT) {
      if (depth === 0) return p - 1;
      depth--;
      p -= 2;
    } else {
      p--;
    }
  }
  return -1;
}

/**
 * A name after optional whitespace, `#xx` escapes decoded; '' when any decoded byte is outside 0x21-0x7e. Dropping
 * such bytes instead would let `/adbe.pkcs7.detached#01` pass for a supported name.
 */
function readName(r: Reader, from: number, end: number): string {
  let p = from;
  let b = r.at(p);
  while (p < end && isWhite(b)) b = r.at(++p);
  if (b !== SLASH) return '';
  let out = '';
  let printable = true;
  b = r.at(++p);
  while (p < end) {
    if (isWhite(b) || isDelimiter(b)) break;
    let value = b;
    if (b === 0x23 && p + 2 < end) {
      const hi = hexValue(r.at(p + 1));
      const lo = hi >= 0 ? hexValue(r.at(p + 2)) : -1;
      if (lo >= 0) {
        value = hi * 16 + lo;
        p += 2;
      }
    }
    if (value >= 0x21 && value <= 0x7e) out += String.fromCharCode(value);
    else printable = false;
    b = r.at(++p);
  }
  return printable ? out : '';
}

/**
 * The /SubFilter of the dictionary that holds the /ByteRange token at `at`. Only the dictionary's own level counts,
 * so a neighbouring signature or a nested dictionary cannot lend its value. Hex strings are walked over, because
 * /Contents is far longer than the keys and may sit between them, and so are literal strings, whose text may hold
 * any byte. Everything it reads, in both directions, is paid from one allowance per match; when that is spent the
 * answer is ''.
 */
function readSubFilter(r: Reader, at: number): string {
  return r.bounded(MAX_DICT_SCAN_BYTES, '', () => {
    const start = dictStart(r, at);
    return start < 0 ? '' : scanDict(r, start + 2);
  });
}

/** Walks the dictionary body from `from` to its `>>` at depth 0 and returns the first depth-0 /SubFilter name. */
function scanDict(r: Reader, from: number): string {
  let depth = 0;
  let found = '';
  let seen = false;
  let p = from;
  while (p < r.length) {
    const b = r.at(p);
    if (b === LT) {
      if (r.at(p + 1) === LT) {
        depth++;
        p += 2;
        continue;
      }
      p++;
      while (p < r.length && r.at(p) !== GT) p++;
      p++;
    } else if (b === LPAREN) {
      p = literalEnd(r, p) + 1;
    } else if (b === GT && r.at(p + 1) === GT) {
      if (depth === 0) return found;
      depth--;
      p += 2;
    } else if (b === SLASH && depth === 0 && !seen) {
      // The slash is read; compare the rest and move past what matched (it holds no delimiter), not past the
      // byte that differed, which may open or close something.
      const k = matchLength(r, p, SUB_FILTER, 1);
      if (k === SUB_FILTER.length) {
        const after = r.at(p + k);
        if (after === -1 || isWhite(after) || isDelimiter(after)) {
          found = readName(r, p + k, Math.min(r.length, p + k + NAME_WINDOW));
          seen = true;
        }
      }
      p += k;
    } else {
      p++;
    }
  }
  return '';
}

type Decoded = { cms: Uint8Array } | { problem: 'bad-contents' | 'contents-too-large' };

const OVERLAPPING: Decoded = { problem: 'bad-contents' };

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

/** Decodes the gap in one pass, so a gap costs its length once. */
function readGap(r: Reader, from: number, to: number): Decoded {
  if (to - from < 2 || r.at(from) !== LT || r.at(to - 1) !== GT) return { problem: 'bad-contents' };
  // Every match (up to MAX_SIGNATURES) may share one gap, so the bound is applied before the gap is looked at.
  if (to - from > MAX_GAP_BYTES) return { problem: 'contents-too-large' };
  // Never more than MAX_CMS_BYTES: a digit beyond that ends the decoding as contents-too-large.
  const decoded = new Uint8Array(Math.min(Math.ceil((to - from - 2) / 2), MAX_CMS_BYTES));
  let nibbles = 0;
  let nonZero = false;
  for (let p = from + 1; p < to - 1; p++) {
    const b = r.at(p);
    const v = hexValue(b);
    if (v >= 0) {
      if (nibbles === 2 * MAX_CMS_BYTES) return { problem: 'contents-too-large' };
      const i = nibbles >> 1;
      decoded[i] = nibbles % 2 === 0 ? v << 4 : (decoded[i] as number) | v;
      if (v !== 0) nonZero = true;
      nibbles++;
    } else if (!isWhite(b)) return { problem: 'bad-contents' };
  }
  if (nibbles === 0 || nibbles % 2 === 1 || !nonZero) return { problem: 'bad-contents' };
  const cms = trimPadding(decoded.subarray(0, nibbles / 2));
  // A compact copy, so the per-call cache does not keep the padding's room alive.
  return cms ? { cms: cms.slice() } : { problem: 'bad-contents' };
}

/**
 * Finds `/ByteRange` tokens in the raw bytes and returns, for each, the signed ranges and the hex string in the gap
 * between them. The gap is the only place a signature can sit without being signed itself, so reading it from the
 * ranges cannot disagree with them. No object tree, no xref, no decompression: a hostile file never gets to steer us.
 *
 * `options.work` exists for tests of the cost bound: when given, the bytes read during the call (each read counted,
 * re-reads included) are added to `work.bytes`.
 */
export function findSignatures(file: Uint8Array, options?: { work?: { bytes: number } }): RawSignature[] {
  if (file.length > MAX_PDF_BYTES) {
    throw new ToolError('file-too-large', 'The file is larger than the supported size.', { field: 'data' });
  }
  const r = new Reader(file);
  try {
    return scan(r);
  } finally {
    if (options?.work) options.work.bytes += r.spent;
  }
}

function scan(r: Reader): RawSignature[] {
  if (nextToken(r, MAGIC, 0, Math.min(r.length, HEADER_WINDOW)) < 0) {
    throw new ToolError('not-a-pdf', 'The file is not a PDF.', { field: 'data' });
  }

  const found: RawSignature[] = [];
  // Matches may share one gap; decode it once per call (local, so no state outlives the call).
  const gaps = new Map<string, Decoded>();
  // Every distinct gap that reached the gap stage, as [start, end). The signature gaps of a real PDF never overlap, so
  // a gap that overlaps an earlier one without being identical to it is refused unread: the gaps that are read are
  // disjoint and together cost at most the file length.
  const seen: (readonly [number, number])[] = [];
  let from = 0;
  for (;;) {
    const tokenAt = nextToken(r, TOKEN, from, r.length);
    if (tokenAt < 0) break;
    from = tokenAt + TOKEN.length;
    const next = r.at(from);
    if (next !== -1 && !isWhite(next) && !isDelimiter(next)) {
      // Not a slash (that is a delimiter), so no token starts here.
      from++;
      continue;
    }
    if (found.length === MAX_SIGNATURES) {
      throw new ToolError('too-many-signatures', 'The file holds more signatures than can be checked.', {
        field: 'data',
      });
    }
    const index = found.length + 1;
    const declared = readRanges(r, from);
    // A token outside the bytes it declares as signed (an appended update reusing old offsets) proves nothing.
    const ranges = declared && (inside(declared[0], tokenAt) || inside(declared[1], tokenAt)) ? declared : null;
    const subFilter = ranges ? readSubFilter(r, tokenAt) : '';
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
    const base = { index, subFilter, ranges, coversWholeFile: end === r.length, bytesAfter: r.length - end };
    const key = `${String(ranges[0][1])}:${String(ranges[1][0])}`;
    let gap = gaps.get(key);
    if (!gap) {
      const start = ranges[0][1];
      const stop = ranges[1][0];
      gap = seen.some(([s, e]) => start < e && s < stop) ? OVERLAPPING : readGap(r, start, stop);
      // An empty gap holds no bytes, so nothing can overlap it.
      if (start < stop) seen.push([start, stop]);
      gaps.set(key, gap);
    }
    found.push(
      'cms' in gap ? { ...base, cms: gap.cms.slice(), problem: '' } : { ...base, cms: null, problem: gap.problem },
    );
  }
  return found;
}
