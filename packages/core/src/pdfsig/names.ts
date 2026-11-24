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

/** RFC 4514 allows any character as \XX pairs of its UTF-8 bytes; a lone surrogate encodes as U+FFFD's bytes. */
const hexPairs = (ch: string): string =>
  Array.from(utf8.encode(ch), (b) => `\\${b.toString(16).padStart(2, '0')}`).join('');

function escapeValue(value: string): string {
  // Code points, not grapheme clusters: only single code points are ever escaped, so splitting a cluster cannot matter.
  const chars = Array.from(value);
  return chars
    .map((ch, i) => {
      if (invisible(ch)) return hexPairs(ch);
      if (SPECIAL.has(ch)) return `\\${ch}`;
      if (i === 0 && (ch === '#' || ch === ' ')) return `\\${ch}`;
      if (i === chars.length - 1 && ch === ' ') return `\\${ch}`;
      return ch;
    })
    .join('');
}

/**
 * RFC 4514 string of a parsed name: most specific RDN first, values escaped, unknown types as dotted OIDs. `rdns` is
 * in encoded order (most general first), as a certificate stores it. A value marked `encoded` is a value that is not a
 * string, already written as `#` and the hex of its BER (RFC 4514 2.4), and is written unescaped.
 */
export function distinguishedName(rdns: readonly { type: string; value: string; encoded?: boolean }[][]): string {
  return rdns
    .toReversed()
    .map((rdn) =>
      rdn
        .map(({ type, value, encoded }) => `${SHORT_NAMES.get(type) ?? type}=${encoded ? value : escapeValue(value)}`)
        .join('+'),
    )
    .join(',');
}
