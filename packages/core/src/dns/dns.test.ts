import { describe, expect, it } from 'vitest';
import type { DnsRecordType, DnsResolver } from './types.ts';
import { lookupDns, normalizeDnsName } from './dns.ts';

function codeError(code: string, message = code): Error {
  return Object.assign(new Error(message), { code });
}

function fake(
  answers: Partial<Record<DnsRecordType, unknown>>,
  calls: Array<[string, DnsRecordType]> = [],
): DnsResolver {
  return {
    resolve(name, type) {
      calls.push([name, type]);
      const answer = answers[type];
      // Rejecting with non-Errors is deliberate: resolvers in the wild do throw strings.
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      return Array.isArray(answer) ? Promise.resolve(answer as string[]) : Promise.reject(answer);
    },
  };
}

describe('normalizeDnsName', () => {
  it('lower-cases, strips one trailing dot and trims', () => {
    expect(normalizeDnsName('Example.COM.')).toBe('example.com');
    expect(normalizeDnsName('  example.com \n')).toBe('example.com');
  });

  it('strips exactly one trailing dot', () => {
    expect(() => normalizeDnsName('example.com..')).toThrow(expect.objectContaining({ code: 'invalid-hostname' }));
  });

  it('converts internationalised names to punycode', () => {
    expect(normalizeDnsName('bücher.de')).toBe('xn--bcher-kva.de');
  });

  it('accepts underscore service labels and reverse names', () => {
    expect(normalizeDnsName('_dmarc.example.com')).toBe('_dmarc.example.com');
    expect(normalizeDnsName('_sip._tcp.example.com')).toBe('_sip._tcp.example.com');
    expect(normalizeDnsName('4.4.8.8.in-addr.arpa')).toBe('4.4.8.8.in-addr.arpa');
    expect(normalizeDnsName('1.0.0.0.ip6.arpa')).toBe('1.0.0.0.ip6.arpa');
  });

  it.each([
    '',
    '   ',
    'a..b',
    '-a.com',
    'a-.com',
    'a b.com',
    `${'x'.repeat(64)}.com`,
    'http://a.com',
    'a.com/x',
    'a.com:53',
    'user@a.com',
    'a\u0000.com',
    'a\u001f.com',
    'a\u007f.com',
    'a_b.com',
    '.',
    '.a.com',
    `${'a'.repeat(63)}.${'a'.repeat(63)}.${'a'.repeat(63)}.${'a'.repeat(63)}.com`,
  ])('rejects %j', (bad) => {
    expect(() => normalizeDnsName(bad)).toThrow(expect.objectContaining({ code: 'invalid-hostname', field: 'name' }));
  });

  it('treats an ideographic full stop like a trailing dot', () => {
    expect(normalizeDnsName('example.com。')).toBe('example.com');
  });

  it('rejects IP literals with a PTR hint', () => {
    for (const ip of ['8.8.8.8', '2001:db8::1', '[2001:db8::1]', '8.8.8.8.', '８.８.８.８']) {
      expect(() => normalizeDnsName(ip)).toThrow(
        expect.objectContaining({ code: 'invalid-hostname', message: expect.stringMatching(/PTR/) as unknown }),
      );
    }
  });
});

describe('lookupDns', () => {
  it('maps per-type failures without failing the call', async () => {
    const enotfound = codeError('ENOTFOUND');
    const etimeout = codeError('ETIMEOUT');
    const r = await lookupDns(
      { name: 'example.com', types: ['A', 'MX', 'TXT'] },
      fake({ A: ['93.184.216.34'], MX: enotfound, TXT: etimeout }),
    );
    expect(r).toEqual({
      name: 'example.com',
      results: [
        { type: 'A', records: ['93.184.216.34'] },
        { type: 'MX', records: [], error: 'not-found' },
        { type: 'TXT', records: [], error: 'timeout' },
      ],
    });
  });

  it.each([
    ['ENODATA', 'not-found'],
    ['ETIMEDOUT', 'timeout'],
    ['ECONNREFUSED', 'failed'],
    ['ESERVFAIL', 'failed'],
    [undefined, 'failed'],
  ])('maps code %s to %s', async (code, expected) => {
    const err = code ? codeError(code) : new Error('boom');
    const r = await lookupDns({ name: 'example.com', types: ['A'] }, fake({ A: err }));
    expect(r.results[0]).toEqual({ type: 'A', records: [], error: expected });
  });

  it('treats a thrown string as failed', async () => {
    const r = await lookupDns({ name: 'example.com', types: ['A'] }, fake({ A: 'nope' }));
    expect(r.results[0]).toEqual({ type: 'A', records: [], error: 'failed' });
  });

  it('never leaks the raw error message', async () => {
    const err = codeError('ESERVFAIL', 'query to 10.0.0.53 failed');
    const r = await lookupDns({ name: 'example.com', types: ['A'] }, fake({ A: err }));
    expect(JSON.stringify(r)).not.toContain('10.0.0.53');
  });

  it('normalises the name once and de-duplicates types in first-seen order', async () => {
    const calls: Array<[string, DnsRecordType]> = [];
    const r = await lookupDns(
      { name: 'Example.COM.', types: ['MX', 'A', 'MX', 'A'] },
      fake({ A: ['1.1.1.1'], MX: ['10 mx.example.com'] }, calls),
    );
    expect(r.name).toBe('example.com');
    expect(r.results.map((x) => x.type)).toEqual(['MX', 'A']);
    expect(calls).toHaveLength(2);
    expect(calls.every(([n]) => n === 'example.com')).toBe(true);
  });

  it('queries all types in parallel', async () => {
    let inFlight = 0;
    let peak = 0;
    const resolver: DnsResolver = {
      async resolve() {
        inFlight++;
        peak = Math.max(peak, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 5));
        inFlight--;
        return [];
      },
    };
    await lookupDns({ name: 'example.com', types: ['A', 'AAAA', 'MX'] }, resolver);
    expect(peak).toBe(3);
  });

  it('truncates long records and caps records per type', async () => {
    const many = Array.from({ length: 150 }, (_, i) => `r${String(i)}`);
    const r = await lookupDns(
      { name: 'example.com', types: ['TXT', 'NS'] },
      fake({ TXT: ['x'.repeat(5000)], NS: many }),
    );
    expect(r.results[0]?.records[0]).toHaveLength(4096);
    expect(r.results[1]?.records).toHaveLength(100);
  });

  it('rejects an invalid name before querying', async () => {
    const calls: Array<[string, DnsRecordType]> = [];
    await expect(lookupDns({ name: 'a..b', types: ['A'] }, fake({}, calls))).rejects.toMatchObject({
      code: 'invalid-hostname',
    });
    expect(calls).toHaveLength(0);
  });
});
