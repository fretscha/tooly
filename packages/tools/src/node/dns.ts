import { Resolver } from 'node:dns/promises';
import type { DnsRecordType, DnsResolver } from '@tooly/core';

/** The slice of `node:dns/promises` Resolver used here; also the seam for tests. */
export interface NodeResolverLike {
  setServers(servers: string[]): void;
  cancel(): void;
  resolve4(name: string): Promise<unknown>;
  resolve6(name: string): Promise<unknown>;
  resolveCname(name: string): Promise<unknown>;
  resolveMx(name: string): Promise<unknown>;
  resolveNs(name: string): Promise<unknown>;
  resolvePtr(name: string): Promise<unknown>;
  resolveSoa(name: string): Promise<unknown>;
  resolveSrv(name: string): Promise<unknown>;
  resolveTxt(name: string): Promise<unknown>;
  resolveCaa(name: string): Promise<unknown>;
}

export type NodeResolverFactory = (options: { timeout: number; tries: number }) => NodeResolverLike;

interface MxRecord {
  priority: number;
  exchange: string;
}
interface SrvRecord {
  priority: number;
  weight: number;
  port: number;
  name: string;
}
interface SoaRecord {
  nsname: string;
  hostmaster: string;
  serial: number;
  refresh: number;
  retry: number;
  expire: number;
  minttl: number;
}
type CaaRecord = { critical?: number } & Record<string, unknown>;

function formatOne(type: DnsRecordType, record: unknown): string {
  switch (type) {
    case 'MX': {
      const r = record as MxRecord;
      return `${String(r.priority)} ${r.exchange}`;
    }
    case 'SRV': {
      const r = record as SrvRecord;
      return [r.priority, r.weight, r.port, r.name].join(' ');
    }
    case 'SOA': {
      const r = record as SoaRecord;
      return [r.nsname, r.hostmaster, r.serial, r.refresh, r.retry, r.expire, r.minttl].join(' ');
    }
    case 'CAA': {
      const r = record as CaaRecord;
      // The tag is whatever key Node produced besides `critical`; guessing a default would report another record.
      const tag = Object.keys(r).find((key) => key !== 'critical');
      if (tag === undefined) {
        throw new Error('CAA record has no tag');
      }
      const value = String(r[tag]).replace(/[\\"]/g, '\\$&');
      return `${r.critical ? '128' : '0'} ${tag} "${value}"`;
    }
    case 'TXT':
      return (record as string[]).join('');
    default:
      return record as string;
  }
}

/** Pure per-type formatting of what Node's resolver returns (SOA arrives as a single object, not a list). */
export function formatDnsRecords(type: DnsRecordType, raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : [raw];
  return list.map((record) => formatOne(type, record));
}

function query(resolver: NodeResolverLike, name: string, type: DnsRecordType): Promise<unknown> {
  switch (type) {
    case 'A':
      return resolver.resolve4(name);
    case 'AAAA':
      return resolver.resolve6(name);
    case 'CNAME':
      return resolver.resolveCname(name);
    case 'MX':
      return resolver.resolveMx(name);
    case 'NS':
      return resolver.resolveNs(name);
    case 'PTR':
      return resolver.resolvePtr(name);
    case 'SOA':
      return resolver.resolveSoa(name);
    case 'SRV':
      return resolver.resolveSrv(name);
    case 'TXT':
      return resolver.resolveTxt(name);
    case 'CAA':
      return resolver.resolveCaa(name);
  }
}

function timeoutError(timeoutMs: number): Error {
  return Object.assign(new Error(`DNS query exceeded ${String(timeoutMs)} ms`), { code: 'ETIMEOUT' });
}

/**
 * `servers` entries are `ip` or `ip:port`; an invalid entry throws a plain Error at construction because it is
 * a deployment configuration mistake, not user input. `createResolver` is a test seam.
 */
export function createNodeDnsResolver(
  options: { servers: string[] | 'system'; timeoutMs: number },
  createResolver: NodeResolverFactory = (o) => new Resolver(o),
): DnsResolver {
  const { servers, timeoutMs } = options;
  const build = (): NodeResolverLike => {
    const resolver = createResolver({ timeout: timeoutMs, tries: 1 });
    if (servers !== 'system') {
      resolver.setServers(servers);
    }
    return resolver;
  };
  build(); // fail fast on a bad server list

  return {
    async resolve(name, type) {
      // A fresh Resolver per query keeps cancel() from aborting sibling queries.
      const resolver = build();
      let timer: NodeJS.Timeout | undefined;
      const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          resolver.cancel();
          reject(timeoutError(timeoutMs));
        }, timeoutMs);
      });
      try {
        // Node's own timeout is per try and per server; this timer is the hard upper bound.
        const raw = await Promise.race([query(resolver, name, type), deadline]);
        return formatDnsRecords(type, raw);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
