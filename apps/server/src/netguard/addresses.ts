import { BlockList, isIP } from 'node:net';
import ipaddr from 'ipaddr.js';

export interface AddressClassification {
  public: boolean;
  /**
   * Why the verdict fell this way. Blocked: the matched range (`loopback`, `private`, `nat64-embedded-private`, ...),
   * `not-global-unicast` or `invalid` for junk. Public: `unicast`, or the wrapper name (`nat64`, `6to4`, `ipv4Mapped`,
   * `isatap`) when the address is public because the IPv4 address inside it is.
   */
  reason: string;
}

const INVALID: AddressClassification = { public: false, reason: 'invalid' };
const PUBLIC: AddressClassification = { public: true, reason: 'unicast' };

// ipaddr.js 2.5.0 already reports every IPv4 range we block (0/8, 100.64/10, 192.0.0/24, 192.0.2/24, 198.18/15,
// 198.51.100/24, 203.0.113/24, 240/4, broadcast, ...) as non-unicast, and the IPv6 table covers unspecified, loopback,
// link-local, unique-local, multicast, documentation, discard, ORCHID, site-local and Teredo. Allow-listing on
// `unicast` also blocks anything the library adds later. These CIDRs are the gaps in its range names.
const NAT64_WELL_KNOWN = ipaddr.IPv6.parseCIDR('64:ff9b::/96');
// Deprecated IPv4-compatible addresses (::/96). ipaddr.js reads the dotted spelling "::8.8.8.8" as IPv4-mapped
// (::ffff:808:808), which silently changes the address, and calls the hex spelling "::808:808" plain unicast. The
// form is dead and Node may dial it oddly, so it is refused outright. Node's own BlockList decides membership on the
// original text, so no parser disagreement can hide one.
const IPV4_COMPATIBLE = new BlockList();
IPV4_COMPATIBLE.addSubnet('::', 96, 'ipv6');

// RFC 4291: only 2000::/3 is global unicast. Everything outside it that the library's range table does not name
// (NAT64 network-specific prefixes, fe00::, 100::1:0:0:0:0, ::1:7f00:1, ...) is refused instead of trusted by omission.
const GLOBAL_UNICAST = ipaddr.IPv6.parseCIDR('2000::/3');

function embedded(wrapper: string, octets: number[]): AddressClassification {
  const inner = classifyIPv4(new ipaddr.IPv4(octets));
  // A wrapper is exactly as dangerous as the address inside it: the OS or a NAT64 gateway forwards to that IPv4 host.
  return inner.public
    ? { public: true, reason: wrapper }
    : { public: false, reason: `${wrapper}-embedded-${inner.reason}` };
}

function classifyIPv4(addr: ipaddr.IPv4): AddressClassification {
  const range = addr.range();
  return range === 'unicast' ? PUBLIC : { public: false, reason: range };
}

function isIsatap(addr: ipaddr.IPv6): boolean {
  return (addr.parts[4] === 0 || addr.parts[4] === 0x200) && addr.parts[5] === 0x5efe;
}

function classifyIPv6(addr: ipaddr.IPv6): AddressClassification {
  const range = addr.range();
  const bytes = addr.toByteArray();
  switch (range) {
    case 'unicast':
      if (!addr.match(GLOBAL_UNICAST)) return { public: false, reason: 'not-global-unicast' };
      // ISATAP interface identifier (RFC 5214): 0000:5efe or 0200:5efe followed by the IPv4 address a host tunnels to.
      if (isIsatap(addr)) {
        return embedded('isatap', bytes.slice(12, 16));
      }
      return PUBLIC;
    case 'ipv4Mapped':
      return embedded('ipv4Mapped', bytes.slice(12, 16));
    case 'rfc6052':
      // A NAT64 gateway forwards 64:ff9b::/96 to the embedded IPv4 host, so it is exactly as public as that host.
      // 64:ff9b::/96 embeds an IPv4 address; the local-use 64:ff9b:1::/48 prefix is operator-defined, so it never is public.
      return addr.match(NAT64_WELL_KNOWN)
        ? embedded('nat64', bytes.slice(12, 16))
        : { public: false, reason: 'nat64-local-use' };
    case '6to4': {
      const outer = embedded('6to4', bytes.slice(2, 6));
      // A 6to4 prefix can still carry an ISATAP identifier, whose own IPv4 address is a second tunnel target.
      if (!outer.public || !isIsatap(addr)) return outer;
      const inner = embedded('isatap', bytes.slice(12, 16));
      return inner.public ? outer : { public: false, reason: `6to4-${inner.reason}` };
    }
    default:
      // Teredo (obfuscated client address, never a legitimate target) and every other special range.
      return { public: false, reason: range };
  }
}

/**
 * Decides whether a textual IP literal may be dialled on behalf of a user. Allow-list semantics: only text that parses
 * as a canonical IP literal and lands in global unicast space (after unwrapping embedded IPv4) is public.
 */
export function classifyAddress(ip: string): AddressClassification {
  // Node's own inet_pton is the strict gate: ipaddr.js parseInt()s dotted tails, so "::ffff:0177.0.0.1" would parse
  // as 177.0.0.1 although inet_aton-style readers see 127.0.0.1. Whatever Node rejects is never classified.
  if (typeof ip !== 'string' || ip === '' || isIP(ip) === 0) return INVALID;
  try {
    if (ip.includes(':')) {
      // ipaddr.js accepts zone ids ("fe80::1%eth0"); a zone only matters for link-local, which is never public anyway,
      // but the string would not be a plain address, so refuse it everywhere.
      if (ip.includes('%') || !ipaddr.IPv6.isValid(ip)) return INVALID;
      const parsed = ipaddr.IPv6.parse(ip);
      const range = parsed.range();
      if (range !== 'unspecified' && range !== 'loopback' && IPV4_COMPATIBLE.check(ip, 'ipv6')) {
        return { public: false, reason: 'ipv4Compatible-deprecated' };
      }
      return classifyIPv6(parsed);
    }
    // ipaddr.js also parses "127.1", "0x7f.0.0.1", "017700000001" and "2130706433" (inet_aton forms). Those are
    // ambiguous between libraries and resolvers, so only strict dotted decimal is accepted.
    if (!ipaddr.IPv4.isValidFourPartDecimal(ip)) return INVALID;
    return classifyIPv4(ipaddr.IPv4.parse(ip));
  } catch {
    // Unreachable after the isValid checks, but a parser exception must never turn into "public".
    return INVALID;
  }
}

export function isPublicAddress(ip: string): boolean {
  return classifyAddress(ip).public;
}
