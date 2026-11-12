/**
 * SSRF guard for outbound connections to user-supplied hosts. Nothing in this milestone uses it yet.
 *
 * ```ts
 * const resolver = new dns.promises.Resolver();
 * tls.connect({ host, port, lookup: createGuardedLookup(resolveAllWith(resolver)) });
 * ```
 *
 * Two guarantees:
 * 1. If ANY address a name resolves to is non-public, the lookup fails with BlockedAddressError.
 * 2. The socket connects to one of the exact addresses that were vetted; Node never resolves the name a second time.
 */
import type { LookupAddress, LookupOptions } from 'node:dns';
import { isIP, type LookupFunction } from 'node:net';
import ipaddr from 'ipaddr.js';
import { classifyAddress } from './addresses.ts';

export type ResolveAll = (hostname: string) => Promise<string[]>;

export class BlockedAddressError extends Error {
  readonly code = 'EBLOCKED';
  readonly address: string;
  readonly hostname: string;
  readonly reason: string;

  constructor(details: { address: string; hostname: string; reason: string }) {
    // The resolved address stays out of the message: it can reveal internal DNS to an API caller. It is on `.address` for logs.
    super(`Host "${details.hostname}" is not allowed: it resolves to a non-public address (${details.reason})`);
    this.name = 'BlockedAddressError';
    this.address = details.address;
    this.hostname = details.hostname;
    this.reason = details.reason;
  }
}

function notFound(hostname: string): NodeJS.ErrnoException {
  // Resolver error text is deliberately dropped: it can name internal resolvers.
  return Object.assign(new Error(`Host "${hostname}" could not be resolved`), { code: 'ENOTFOUND', hostname });
}

function requestedFamily(options: LookupOptions): 4 | 6 | 0 {
  if (options.family === 4 || options.family === 'IPv4') return 4;
  if (options.family === 6 || options.family === 'IPv6') return 6;
  return 0;
}

async function vet(resolveAll: ResolveAll, hostname: string, family: 4 | 6 | 0): Promise<LookupAddress[]> {
  let answers: string[];
  if (isIP(hostname) !== 0) {
    // A literal needs no resolver, and handing it to one could return something else entirely.
    answers = [hostname];
  } else {
    try {
      answers = await resolveAll(hostname);
    } catch {
      throw notFound(hostname);
    }
  }
  if (answers.length === 0) throw notFound(hostname);

  // Fail on ANY non-public answer instead of filtering it out: a name that resolves to both a public and a private
  // address is a DNS-rebinding setup, and quietly dropping the private half would hide the attack.
  const vetted: LookupAddress[] = [];
  for (const answer of answers) {
    const verdict = classifyAddress(answer);
    if (!verdict.public) throw new BlockedAddressError({ address: answer, hostname, reason: verdict.reason });
    const parsed = ipaddr.parse(answer);
    vetted.push({ address: parsed.toString(), family: parsed.kind() === 'ipv4' ? 4 : 6 });
  }

  const matching = family === 0 ? vetted : vetted.filter((entry) => entry.family === family);
  if (matching.length === 0) throw notFound(hostname);
  return matching;
}

/**
 * Builds a `lookup` function for net / tls / http(s) / undici. The returned addresses are the vetted ones, in canonical
 * form, so the socket connects to an IP we checked: with no second resolution there is no window for a DNS-rebinding
 * answer to swap in a private address between check and connect (TOCTOU).
 */
export function createGuardedLookup(resolveAll: ResolveAll): LookupFunction {
  // Node's own callers use both (hostname, callback) and (hostname, options, callback), and options may be a family number.
  return (hostname, ...rest: unknown[]) => {
    const callback = rest.find((arg) => typeof arg === 'function') as LookupCallback;
    const raw = rest[0];
    const options: LookupOptions =
      typeof raw === 'number' ? { family: raw } : typeof raw === 'object' && raw !== null ? raw : {};

    // vet() is async, so a synchronous throw from resolveAll is an ordinary rejection and the callback is always
    // asynchronous. The callback sits outside the try/catch so a throwing callback can never trigger a second call.
    const settle = async (): Promise<{ error: NodeJS.ErrnoException } | { addresses: LookupAddress[] }> => {
      try {
        return { addresses: await vet(resolveAll, hostname, requestedFamily(options)) };
      } catch (error) {
        return { error: error as NodeJS.ErrnoException };
      }
    };
    void settle().then((outcome) => {
      if ('error' in outcome) {
        callback(outcome.error, '');
        return;
      }
      const [first] = outcome.addresses;
      if (options.all || !first) callback(null, outcome.addresses);
      else callback(null, first.address, first.family);
    });
  };
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

interface FamilyResolver {
  resolve4(name: string): Promise<string[]>;
  resolve6(name: string): Promise<string[]>;
}

function isNoData(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return code === 'ENODATA' || code === 'ENOTFOUND';
}

/** Adapts a `node:dns/promises` Resolver: A and AAAA in parallel, one family's "no records" is just an empty list. */
export function resolveAllWith(resolver: FamilyResolver): ResolveAll {
  return async (hostname) => {
    const [v4, v6] = await Promise.allSettled([resolver.resolve4(hostname), resolver.resolve6(hostname)]);
    const failures = [v4, v6].filter((r): r is PromiseRejectedResult => r.status === 'rejected' && !isNoData(r.reason));
    const [firstFailure] = failures;
    if (failures.length === 2 && firstFailure) throw firstFailure.reason;
    return [v4, v6].flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  };
}
