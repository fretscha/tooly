import { MAX_NAME_CHARS } from './limits.ts';

// RFC 4514 section 3 lists the first nine; the rest are registered LDAP descriptors that qualified (eIDAS) signer
// certificates carry, where a dotted OID would hide the signer's name.
const SHORT_NAMES: ReadonlyMap<string, string> = new Map([
  ['2.5.4.3', 'CN'],
  ['2.5.4.7', 'L'],
  ['2.5.4.8', 'ST'],
  ['2.5.4.10', 'O'],
  ['2.5.4.11', 'OU'],
  ['2.5.4.6', 'C'],
  ['2.5.4.9', 'STREET'],
  ['0.9.2342.19200300.100.1.25', 'DC'],
  ['0.9.2342.19200300.100.1.1', 'UID'],
  ['2.5.4.4', 'SN'],
  ['2.5.4.5', 'serialNumber'],
  ['2.5.4.12', 'title'],
  ['2.5.4.42', 'givenName'],
  ['2.5.4.43', 'initials'],
  ['2.5.4.97', 'organizationIdentifier'],
]);

const SPECIAL = new Set([',', '+', '"', '\\', '<', '>', ';']);
const utf8 = new TextEncoder();

// Characters that change what a reader sees without being seen: C0 and C1 controls, DEL, line and paragraph
// separators, format characters (bidi controls such as U+202E, zero-width characters, the byte order mark), lone
// surrogates, and U+FFFD, which stands for input that did not decode.
const FORMAT_OR_SURROGATE = /[\p{Cf}\p{Cs}]/u;

function invisible(ch: string): boolean {
  const code = ch.codePointAt(0) ?? 0;
  if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return true;
  if (code === 0x2028 || code === 0x2029 || code === 0xfffd) return true;
  return FORMAT_OR_SURROGATE.test(ch);
}

const pair = (b: number): string => `\\${b.toString(16).padStart(2, '0')}`;

/** RFC 4514 allows any character as \XX pairs of its UTF-8 bytes; a lone surrogate encodes as U+FFFD's bytes. */
function hexPairs(ch: string): string {
  const code = ch.codePointAt(0) ?? 0;
  // One byte below 0x80; control characters are the common case and need no encoder.
  return code < 0x80 ? pair(code) : Array.from(utf8.encode(ch), pair).join('');
}

/** The written form of one code point of a value; `first` and `last` say where in the value it stands. */
function escapeChar(ch: string, first: boolean, last: boolean): string {
  if (invisible(ch)) return hexPairs(ch);
  if (SPECIAL.has(ch)) return `\\${ch}`;
  if (first && (ch === '#' || ch === ' ')) return `\\${ch}`;
  if (last && ch === ' ') return `\\${ch}`;
  return ch;
}

/** Marks a name cut at MAX_NAME_CHARS. */
const CUT = '…';

/**
 * RFC 4514 string of a parsed name: most specific RDN first, values escaped, unknown types as dotted OIDs. `rdns` is
 * in encoded order (most general first), as a certificate stores it. A value marked `encoded` is a value that is not a
 * string, already written as `#` and the hex of its BER (RFC 4514 2.4), and is written unescaped.
 *
 * A name longer than MAX_NAME_CHARS characters ends at the last whole piece that fits in them (a type with its `=`,
 * one written code point, one hex pair) and gets … after it, so no escape is split. Nothing past the bound is escaped.
 */
export function distinguishedName(rdns: readonly { type: string; value: string; encoded?: boolean }[][]): string {
  // Pieces joined once at the end: a string grown piece by piece stays a chain of hundreds of small strings, and the
  // names of up to 2,500 certificate rows are kept until the result is written.
  const pieces: string[] = [];
  let length = 0;
  const cut = (): string => `${pieces.join('')}${CUT}`;
  // Adds `piece` when it fits; false once the name has to be cut.
  const fits = (piece: string): boolean => {
    if (length + piece.length > MAX_NAME_CHARS) return false;
    pieces.push(piece);
    length += piece.length;
    return true;
  };
  for (let r = rdns.length - 1; r >= 0; r--) {
    const rdn = rdns[r] ?? [];
    for (const [k, { type, value, encoded }] of rdn.entries()) {
      const separator = k > 0 ? '+' : r < rdns.length - 1 ? ',' : '';
      if (!fits(`${separator}${SHORT_NAMES.get(type) ?? type}=`)) return cut();
      if (encoded) {
        // `#` and hex digits: cut between pairs.
        if (!fits(value.slice(0, 1))) return cut();
        for (let i = 1; i < value.length; i += 2) if (!fits(value.slice(i, i + 2))) return cut();
        continue;
      }
      // Code points, not grapheme clusters: only single code points are ever escaped, so splitting a cluster cannot
      // matter.
      for (let i = 0; i < value.length;) {
        const ch = String.fromCodePoint(value.codePointAt(i) ?? 0);
        if (!fits(escapeChar(ch, i === 0, i + ch.length === value.length))) return cut();
        i += ch.length;
      }
    }
  }
  return pieces.join('');
}
