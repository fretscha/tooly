import { describe, expect, it } from 'vitest';
import { parseDnsServers } from './dnsServers.ts';

describe('parseDnsServers', () => {
  it('defaults to Cloudflare and Quad9', () => {
    expect(parseDnsServers(undefined)).toEqual(['1.1.1.1', '9.9.9.9']);
  });

  it('accepts "system" case-insensitively', () => {
    expect(parseDnsServers(' System ')).toBe('system');
  });

  it('accepts IPs with optional ports, including bracketed IPv6', () => {
    expect(parseDnsServers('8.8.8.8, 1.1.1.1:5353,[::1]:53,2001:db8::1')).toEqual([
      '8.8.8.8',
      '1.1.1.1:5353',
      '[::1]:53',
      '2001:db8::1',
    ]);
  });

  it('rejects anything else, naming the bad entries', () => {
    for (const bad of ['', 'dns.google', '1.1.1.1:0', '1.1.1.1:99999', '8.8.8.8,nope', '[::1']) {
      expect(() => parseDnsServers(bad), bad).toThrow(/DNS_SERVERS/);
    }
  });
});
