import { isIP } from 'node:net';
import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context } from 'hono';
import {
  convertIPv4BinaryToString,
  convertIPv4MappedIPv6ToIPv4,
  convertIPv6ToBinary,
  isIPv4MappedIPv6,
} from 'hono/utils/ipaddr';

export const UNKNOWN_CLIENT = 'unknown';
const IPV6_BITS = 128n;
const IPV6_PREFIX_BITS = 64n;

function socketAddress(c: Context): string | undefined {
  try {
    return getConnInfo(c).remote.address;
  } catch {
    // No Node socket behind the context (in-process app.request() calls): the caller falls back to a fixed key.
    return undefined;
  }
}

/** Returns a canonical IP address (IPv4-mapped IPv6 folded to IPv4), or undefined when the text is not an IP. */
function normalise(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  let text = raw.trim();
  const bracketed = /^\[([^\]]+)\](?::\d{1,5})?$/.exec(text);
  if (bracketed) {
    text = bracketed[1] ?? '';
  } else if (text.split(':').length === 2) {
    // "1.2.3.4:5678": a lone colon can only be an IPv4 host:port.
    text = text.split(':')[0] ?? '';
  }
  text = text.replace(/%.*$/, '');
  const family = isIP(text);
  if (family === 0) return undefined;
  if (family === 4) return text;
  const binary = convertIPv6ToBinary(text);
  if (isIPv4MappedIPv6(binary)) return convertIPv4BinaryToString(convertIPv4MappedIPv6ToIPv4(binary));
  return text.toLowerCase();
}

/**
 * The address of the client as far as this server can know it. With no trusted proxy only the socket counts: every
 * header is client-controlled. Behind n trusted proxies the n-th X-Forwarded-For entry from the right is the last one
 * a proxy we operate appended; anything to its left was supplied by the client and is never read.
 */
export function clientIp(c: Context, trustProxy: number): string {
  const socket = normalise(socketAddress(c));
  if (trustProxy > 0) {
    const entries = (c.req.header('x-forwarded-for') ?? '').split(',').map((entry) => entry.trim());
    const picked = entries.length >= trustProxy ? normalise(entries[entries.length - trustProxy]) : undefined;
    if (picked !== undefined) return picked;
  }
  return socket ?? UNKNOWN_CLIENT;
}

/** Rate-limit bucket for a client: an IPv6 /64 is one subscriber, so it must not be 2^64 buckets. */
export function clientKey(c: Context, trustProxy: number): string {
  const ip = clientIp(c, trustProxy);
  if (isIP(ip) !== 6) return ip;
  const prefix = convertIPv6ToBinary(ip) >> (IPV6_BITS - IPV6_PREFIX_BITS);
  const hex = prefix.toString(16).padStart(16, '0');
  return `${hex.slice(0, 4)}:${hex.slice(4, 8)}:${hex.slice(8, 12)}:${hex.slice(12, 16)}::/64`;
}
