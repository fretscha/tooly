import { describe, expect, it, vi } from 'vitest';
import { createNodeDnsResolver, formatDnsRecords, type NodeResolverLike } from './dns.ts';

describe('formatDnsRecords', () => {
  it('passes plain values through', () => {
    for (const type of ['A', 'AAAA', 'CNAME', 'NS', 'PTR'] as const) {
      expect(formatDnsRecords(type, ['one', 'two'])).toEqual(['one', 'two']);
    }
  });

  it('formats MX, SRV and SOA', () => {
    expect(formatDnsRecords('MX', [{ exchange: 'mx.example.com', priority: 10 }])).toEqual(['10 mx.example.com']);
    expect(formatDnsRecords('SRV', [{ name: 'sip.example.com', port: 5060, priority: 1, weight: 5 }])).toEqual([
      '1 5 5060 sip.example.com',
    ]);
    expect(
      formatDnsRecords('SOA', {
        nsname: 'ns1.example.com',
        hostmaster: 'admin.example.com',
        serial: 2024010101,
        refresh: 7200,
        retry: 3600,
        expire: 1209600,
        minttl: 300,
      }),
    ).toEqual(['ns1.example.com admin.example.com 2024010101 7200 3600 1209600 300']);
  });

  it('formats CAA with whichever tag is present', () => {
    expect(formatDnsRecords('CAA', [{ critical: 0, issue: 'letsencrypt.org' }])).toEqual(['0 issue "letsencrypt.org"']);
    expect(formatDnsRecords('CAA', [{ critical: 128, iodef: 'mailto:a@example.com' }])).toEqual([
      '128 iodef "mailto:a@example.com"',
    ]);
    expect(formatDnsRecords('CAA', [{ critical: 0, issuewild: ';' }])).toEqual(['0 issuewild ";"']);
  });

  it('keeps unknown CAA tags, escapes the value and refuses a record without a tag', () => {
    expect(formatDnsRecords('CAA', [{ critical: 0, issuemail: 'x' }])).toEqual(['0 issuemail "x"']);
    expect(formatDnsRecords('CAA', [{ critical: 0, issue: 'a"b\\c' }])).toEqual(['0 issue "a\\"b\\\\c"']);
    expect(() => formatDnsRecords('CAA', [{ critical: 0 }])).toThrow();
  });

  it('joins TXT chunks without a separator', () => {
    expect(formatDnsRecords('TXT', [['v=spf1 ', 'include:x.com ~all'], ['other']])).toEqual([
      'v=spf1 include:x.com ~all',
      'other',
    ]);
  });
});

const ok =
  <T>(value: T) =>
  (): Promise<T> =>
    Promise.resolve(value);

function fakeResolver(overrides: Partial<NodeResolverLike> = {}): NodeResolverLike {
  return {
    setServers: () => undefined,
    cancel: () => undefined,
    resolve4: ok(['93.184.216.34']),
    resolve6: ok([]),
    resolveCname: ok([]),
    resolveMx: ok([{ exchange: 'mx.example.com', priority: 10 }]),
    resolveNs: ok([]),
    resolvePtr: ok([]),
    resolveSoa: ok({}),
    resolveSrv: ok([]),
    resolveTxt: ok([]),
    resolveCaa: ok([]),
    ...overrides,
  };
}

describe('createNodeDnsResolver', () => {
  it('rejects within 1s against an unreachable server without internet access', async () => {
    const resolver = createNodeDnsResolver({ servers: ['127.0.0.1:1'], timeoutMs: 200 });
    const started = Date.now();
    await expect(resolver.resolve('example.com', 'A')).rejects.toBeDefined();
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('throws a plain Error for an invalid server entry at construction', () => {
    expect(() => createNodeDnsResolver({ servers: ['not an address'], timeoutMs: 200 })).toThrow(Error);
  });

  it('configures servers unless "system" and dispatches by type', async () => {
    const setServers = vi.fn();
    const fake = fakeResolver({ setServers });
    const resolver = createNodeDnsResolver({ servers: ['9.9.9.9'], timeoutMs: 200 }, () => fake);
    expect(setServers).toHaveBeenCalledWith(['9.9.9.9']);
    expect(await resolver.resolve('example.com', 'A')).toEqual(['93.184.216.34']);
    expect(await resolver.resolve('example.com', 'MX')).toEqual(['10 mx.example.com']);

    const systemSetServers = vi.fn();
    createNodeDnsResolver({ servers: 'system', timeoutMs: 200 }, () => fakeResolver({ setServers: systemSetServers }));
    expect(systemSetServers).not.toHaveBeenCalled();
  });

  it('rethrows the Node error unchanged so its code survives', async () => {
    const error = Object.assign(new Error('queryA ENOTFOUND x'), { code: 'ENOTFOUND' });
    const fake = fakeResolver({ resolve4: () => Promise.reject(error) });
    const resolver = createNodeDnsResolver({ servers: 'system', timeoutMs: 200 }, () => fake);
    await expect(resolver.resolve('x.test', 'A')).rejects.toBe(error);
  });

  it('cuts off a query that never settles with ETIMEOUT and cancels the resolver', async () => {
    const cancel = vi.fn();
    const fake = fakeResolver({ cancel, resolve4: () => new Promise<string[]>(() => undefined) });
    const resolver = createNodeDnsResolver({ servers: 'system', timeoutMs: 50 }, () => fake);
    await expect(resolver.resolve('example.com', 'A')).rejects.toMatchObject({ code: 'ETIMEOUT' });
    expect(cancel).toHaveBeenCalled();
  });
});
