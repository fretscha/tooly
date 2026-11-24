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

function escapeValue(value: string): string {
  // Code points, not grapheme clusters: only ASCII characters are ever escaped, so splitting a cluster cannot matter.
  const chars = Array.from(value);
  return chars
    .map((ch, i) => {
      const code = ch.codePointAt(0) ?? 0;
      // Control characters would let a name rewrite what the reader sees; RFC 4514 allows any character as \XX.
      if (code < 0x20 || code === 0x7f) return `\\${code.toString(16).padStart(2, '0')}`;
      if (SPECIAL.has(ch)) return `\\${ch}`;
      if (i === 0 && (ch === '#' || ch === ' ')) return `\\${ch}`;
      if (i === chars.length - 1 && ch === ' ') return `\\${ch}`;
      return ch;
    })
    .join('');
}

/**
 * RFC 4514 string of a parsed name: most specific RDN first, values escaped, unknown types as dotted OIDs. `rdns` is
 * in encoded order (most general first), as a certificate stores it.
 */
export function distinguishedName(rdns: readonly { type: string; value: string }[][]): string {
  return rdns
    .toReversed()
    .map((rdn) => rdn.map(({ type, value }) => `${SHORT_NAMES.get(type) ?? type}=${escapeValue(value)}`).join('+'))
    .join(',');
}
