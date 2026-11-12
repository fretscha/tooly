import type { Context } from 'hono';
import { describe, expect, it } from 'vitest';
import { clientIp, clientKey } from '../middleware/clientIp.ts';

function ctx({
  socket,
  xff,
  forwarded,
  realIp,
}: {
  socket?: string;
  xff?: string | undefined;
  forwarded?: string;
  realIp?: string;
}) {
  const headers: Record<string, string | undefined> = {
    'x-forwarded-for': xff,
    forwarded,
    'x-real-ip': realIp,
  };
  return {
    req: { header: (name: string) => headers[name.toLowerCase()] },
    env: socket === undefined ? undefined : { incoming: { socket: { remoteAddress: socket } } },
  } as unknown as Context;
}

describe('clientIp', () => {
  it('returns the socket address and ignores forwarding headers when no proxy is trusted', () => {
    expect(clientIp(ctx({ socket: '10.0.0.1', xff: '6.6.6.6' }), 0)).toBe('10.0.0.1');
    expect(clientIp(ctx({ socket: '10.0.0.1', forwarded: 'for=6.6.6.6', realIp: '6.6.6.6' }), 0)).toBe('10.0.0.1');
  });

  it('takes the trustProxy-th entry from the right of X-Forwarded-For', () => {
    expect(clientIp(ctx({ socket: '10.0.0.1', xff: '6.6.6.6, 203.0.113.9' }), 1)).toBe('203.0.113.9');
    expect(clientIp(ctx({ socket: '10.0.0.1', xff: '6.6.6.6, 203.0.113.9, 10.1.1.1' }), 2)).toBe('203.0.113.9');
    expect(clientIp(ctx({ socket: '10.0.0.1', xff: ' 203.0.113.9 ' }), 1)).toBe('203.0.113.9');
  });

  it('falls back to the socket when the header is missing or has too few entries', () => {
    expect(clientIp(ctx({ socket: '10.0.0.1', xff: undefined }), 1)).toBe('10.0.0.1');
    expect(clientIp(ctx({ socket: '10.0.0.1', xff: '203.0.113.9' }), 2)).toBe('10.0.0.1');
  });

  it('falls back to the socket when the picked entry is not an IP address', () => {
    expect(clientIp(ctx({ socket: '10.0.0.1', xff: '203.0.113.9, garbage' }), 1)).toBe('10.0.0.1');
    expect(clientIp(ctx({ socket: '10.0.0.1', xff: '203.0.113.9, ' }), 1)).toBe('10.0.0.1');
    expect(clientIp(ctx({ socket: '10.0.0.1', xff: '999.1.1.1' }), 1)).toBe('10.0.0.1');
  });

  it('strips an optional port and IPv6 brackets', () => {
    expect(clientIp(ctx({ socket: '10.0.0.1', xff: '203.0.113.9:4711' }), 1)).toBe('203.0.113.9');
    expect(clientIp(ctx({ socket: '10.0.0.1', xff: '[2001:db8::1]:4711' }), 1)).toBe('2001:db8::1');
    expect(clientIp(ctx({ socket: '10.0.0.1', xff: '[2001:db8::1]' }), 1)).toBe('2001:db8::1');
  });

  it('normalises IPv4-mapped IPv6 addresses', () => {
    expect(clientIp(ctx({ socket: '::ffff:1.2.3.4' }), 0)).toBe('1.2.3.4');
    expect(clientIp(ctx({ socket: '10.0.0.1', xff: '::ffff:5.6.7.8' }), 1)).toBe('5.6.7.8');
  });

  it('uses the fixed key "unknown" when there is no socket address', () => {
    expect(clientIp(ctx({}), 0)).toBe('unknown');
    expect(clientIp(ctx({ xff: '203.0.113.9, junk' }), 1)).toBe('unknown');
  });
});

describe('clientKey', () => {
  it('uses the full IPv4 address', () => {
    expect(clientKey(ctx({ socket: '192.0.2.7' }), 0)).toBe('192.0.2.7');
  });

  it('groups IPv6 addresses by their /64 prefix', () => {
    const a = clientKey(ctx({ socket: '2001:db8:1:2::1' }), 0);
    const b = clientKey(ctx({ socket: '2001:db8:1:2:ffff:ffff:ffff:ffff' }), 0);
    const other = clientKey(ctx({ socket: '2001:db8:1:3::1' }), 0);
    expect(a).toBe(b);
    expect(a).not.toBe(other);
    expect(a).toBe('2001:0db8:0001:0002::/64');
  });

  it('maps an IPv4-mapped IPv6 socket to the IPv4 key and keeps "unknown"', () => {
    expect(clientKey(ctx({ socket: '::ffff:192.0.2.7' }), 0)).toBe('192.0.2.7');
    expect(clientKey(ctx({}), 0)).toBe('unknown');
  });
});
