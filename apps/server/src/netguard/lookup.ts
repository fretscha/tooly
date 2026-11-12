/**
 * SSRF guard for outbound connections to user-supplied hosts. Nothing in this milestone uses it yet.
 *
 * Primary API, which leaves no room for a careless override:
 *
 * ```ts
 * const resolveAll = resolveAllWith(new dns.promises.Resolver());
 * const socket = guardedTlsConnect({ host, port }, resolveAll); // or guardedNetConnect({ host, port }, resolveAll)
 * ```
 *
 * Lower-level building block, for `http(s).request` and similar:
 *
 * ```ts
 * http.request({ port, path, ...guardedConnectOptions(host, resolveAll) }); // spread LAST
 * ```
 *
 * Node's `net`, `tls` and `http(s)` never call a `lookup` function when the host is already an IP literal, so a bare
 * `lookup` option lets `host: '127.0.0.1'` straight through. That is why every entry point here classifies a literal
 * itself (throwing BlockedAddressError) before it hands anything to Node. `http.request` also prefers `hostname` over
 * `host`, so `guardedConnectOptions` sets both to the same vetted value.
 *
 * Rules for `guardedConnectOptions`: (1) spread it LAST, so nothing after it can overwrite `host`, `hostname` or
 * `lookup`; (2) never set `host`, `hostname`, `lookup`, `socketPath`, `path` (for `net`), `createConnection`, an `agent`
 * with its own lookup, or `localAddress` alongside it without going through the guard.
 *
 * Guarantees, when used this way:
 * 1. An IP-literal host is dialled only if it is public; the canonical spelling is returned so nothing re-parses it.
 * 2. For a hostname, if ANY address it resolves to is non-public the lookup fails with BlockedAddressError.
 * 3. The socket connects to one of the exact addresses that were vetted; Node never resolves the name a second time.
 */
import type { LookupAddress, LookupOptions } from 'node:dns';
import { connect as netConnect, isIP, type LookupFunction, type Socket } from 'node:net';
import { connect as tlsConnect, type ConnectionOptions, type TLSSocket } from 'node:tls';
import ipaddr from 'ipaddr.js';
import { classifyAddress } from './addresses.ts';

export type ResolveAll = (hostname: string) => Promise<string[]>;

const MAX_HOSTNAME_LENGTH = 253;
const DEFAULT_TIMEOUT_MS = 5000;
const MAX_TIMEOUT_MS = 60_000;

export interface GuardOptions {
  /** How long resolveAll may take before the lookup fails with ETIMEOUT. Default 5000. */
  timeoutMs?: number;
}

export class BlockedAddressError extends Error {
  readonly code = 'EBLOCKED';
  readonly address: string;
  readonly hostname: string;
  readonly reason: string;

  constructor(details: { address: string; hostname: string; reason: string }) {
    // The resolved address stays out of the message: it can reveal internal DNS to an API caller. It is on `.address` for logs.
    // The hostname is caller-supplied, so its length is capped before it is echoed.
    super(
      `Host "${details.hostname.slice(0, MAX_HOSTNAME_LENGTH)}" is not allowed: it resolves to a non-public address (${details.reason})`,
    );
    this.name = 'BlockedAddressError';
    this.address = details.address;
    this.hostname = details.hostname;
    this.reason = details.reason;
  }
}

/** Fixed-text lookup failure. Resolver error text and fields are deliberately dropped: they can name internal servers. */
function lookupFailure(code: 'ENOTFOUND' | 'ETIMEOUT', hostname: string): NodeJS.ErrnoException {
  const shown = hostname.slice(0, MAX_HOSTNAME_LENGTH);
  const what = code === 'ETIMEOUT' ? 'timed out resolving' : 'could not resolve';
  return Object.assign(new Error(`Host "${shown}": ${what}`), { code, hostname: shown });
}

function notFound(hostname: string): NodeJS.ErrnoException {
  return lookupFailure('ENOTFOUND', hostname);
}

function requestedFamily(options: LookupOptions): 4 | 6 | 0 {
  if (options.family === 4 || options.family === 'IPv4') return 4;
  if (options.family === 6 || options.family === 'IPv6') return 6;
  return 0;
}

function withTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(Object.assign(new Error('guard timeout'), { code: 'ETIMEOUT' }));
    }, timeoutMs);
    // A pending lookup must not keep the process alive.
    timer.unref();
  });
  return Promise.race([work, timeout]).finally(() => {
    clearTimeout(timer);
  });
}

async function vet(
  resolveAll: ResolveAll,
  hostname: string,
  family: 4 | 6 | 0,
  timeoutMs: number,
): Promise<LookupAddress[]> {
  let answers: unknown;
  if (isIP(hostname) !== 0) {
    // A literal needs no resolver, and handing it to one could return something else entirely.
    answers = [hostname];
  } else {
    try {
      answers = await withTimeout(resolveAll(hostname), timeoutMs);
    } catch (error) {
      // Our own timer and a resolver's own timeout both become the same sanitised ETIMEOUT; every other resolver
      // failure is ENOTFOUND. Nothing of the original error is forwarded.
      throw (error as NodeJS.ErrnoException | null)?.code === 'ETIMEOUT'
        ? lookupFailure('ETIMEOUT', hostname)
        : notFound(hostname);
    }
  }
  if (!Array.isArray(answers) || answers.length === 0) throw notFound(hostname);

  // Fail on ANY non-public answer instead of filtering it out: a name that resolves to both a public and a private
  // address is a DNS-rebinding setup, and quietly dropping the private half would hide the attack.
  const vetted: LookupAddress[] = [];
  for (const answer of answers as unknown[]) {
    const verdict = classifyAddress(answer as string);
    if (!verdict.public) throw new BlockedAddressError({ address: String(answer), hostname, reason: verdict.reason });
    const parsed = ipaddr.parse(answer as string);
    vetted.push({ address: parsed.toString(), family: parsed.kind() === 'ipv4' ? 4 : 6 });
  }

  const matching = family === 0 ? vetted : vetted.filter((entry) => entry.family === family);
  if (matching.length === 0) throw notFound(hostname);
  return matching;
}

/**
 * WARNING: on its own this does NOT protect against IP-literal hosts. Node never calls `lookup` for them, so callers
 * must use `guardedNetConnect` / `guardedTlsConnect` / `guardedConnectOptions`, or call `assertPublicLiteral(host)`
 * first (undici-style `connect.lookup` included).
 *
 * Builds a `lookup` function for net / tls / http(s) / undici. The returned addresses are the vetted ones, in canonical
 * form, so the socket connects to an IP we checked: with no second resolution there is no window for a DNS-rebinding
 * answer to swap in a private address between check and connect (TOCTOU).
 */
export function createGuardedLookup(resolveAll: ResolveAll, options: GuardOptions = {}): LookupFunction {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS) {
    throw new TypeError(`timeoutMs must be an integer between 1 and ${String(MAX_TIMEOUT_MS)}`);
  }
  // Node's own callers use both (hostname, callback) and (hostname, options, callback), and options may be a family number.
  return (hostname, ...rest: unknown[]) => {
    const callback = rest.find((arg) => typeof arg === 'function') as LookupCallback;
    const raw = rest[0];
    const lookupOptions: LookupOptions =
      typeof raw === 'number' ? { family: raw } : typeof raw === 'object' && raw !== null ? raw : {};

    // vet() is async, so a synchronous throw from resolveAll is an ordinary rejection and the callback is always
    // asynchronous. The callback sits outside the try/catch so a throwing callback can never trigger a second call.
    const settle = async (): Promise<{ error: NodeJS.ErrnoException } | { addresses: LookupAddress[] }> => {
      try {
        return { addresses: await vet(resolveAll, hostname, requestedFamily(lookupOptions), timeoutMs) };
      } catch (error) {
        return { error: error as NodeJS.ErrnoException };
      }
    };
    void settle().then((outcome) => {
      // nextTick moves the callback out of the promise chain: if it throws, that is an uncaught exception as with
      // dns.lookup, not a silently swallowed (or unhandled) rejection.
      process.nextTick(() => {
        if ('error' in outcome) {
          callback(outcome.error, '');
          return;
        }
        const [first] = outcome.addresses;
        if (lookupOptions.all || !first) callback(null, outcome.addresses);
        else callback(null, first.address, first.family);
      });
    });
  };
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

/** Throws BlockedAddressError when `host` is an IP literal that is not public; a no-op for hostnames. */
export function assertPublicLiteral(host: string): void {
  if (isIP(host) === 0) return;
  const verdict = classifyAddress(host);
  if (!verdict.public) throw new BlockedAddressError({ address: host, hostname: host, reason: verdict.reason });
}

export interface GuardedConnectOptions {
  readonly host: string;
  readonly hostname: string;
  readonly lookup: LookupFunction;
}

/**
 * Lower-level building block for `http(s).request`: vets an IP-literal host here (Node bypasses `lookup` for literals,
 * and URL.hostname brackets IPv6, so one pair of brackets around an IPv6 literal is stripped first) and pairs any
 * hostname with the guarded lookup. `host` and `hostname` carry the same vetted value because `http.request` prefers
 * `hostname`. The result is frozen, but spreading copies it: spread it LAST and never set `host`, `hostname`, `lookup`,
 * `socketPath`, `path` (for `net`), `createConnection`, an `agent` with its own lookup, or `localAddress` next to it.
 */
export function guardedConnectOptions(
  rawHost: string,
  resolveAll: ResolveAll,
  options: GuardOptions = {},
): GuardedConnectOptions {
  if (typeof rawHost !== 'string' || rawHost === '') throw new TypeError('host must be a non-empty string');
  const bracketed = /^\[(.*)\]$/.exec(rawHost)?.[1];
  const host = bracketed !== undefined && isIP(bracketed) === 6 ? bracketed : rawHost;
  assertPublicLiteral(host);
  // Hand back the canonical spelling so no consumer re-interprets the caller's text (octal, zone ids, ...).
  const canonical = isIP(host) === 0 ? host : ipaddr.parse(host).toString();
  return Object.freeze({ host: canonical, hostname: canonical, lookup: createGuardedLookup(resolveAll, options) });
}

function validPort(port: unknown): number {
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new TypeError('port must be an integer between 1 and 65535');
  }
  return port;
}

export interface GuardedNetOptions extends GuardOptions {
  /** Socket idle timeout in milliseconds. */
  timeout?: number;
}

export interface GuardedTlsOptions extends GuardedNetOptions {
  rejectUnauthorized?: boolean;
  ALPNProtocols?: string[];
  minVersion?: ConnectionOptions['minVersion'];
}

/** `net.connect` that cannot be pointed at a non-public address. Only the listed options are accepted. */
export function guardedNetConnect(
  target: { host: string; port: number },
  resolveAll: ResolveAll,
  options: GuardedNetOptions = {},
): Socket {
  const port = validPort(target.port);
  const guard = guardedConnectOptions(target.host, resolveAll, { timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS });
  return netConnect({
    port,
    host: guard.host,
    lookup: guard.lookup,
    ...(options.timeout === undefined ? {} : { timeout: options.timeout }),
  });
}

/** `tls.connect` that cannot be pointed at a non-public address. Only the listed options are accepted. */
export function guardedTlsConnect(
  target: { host: string; port: number; servername?: string },
  resolveAll: ResolveAll,
  options: GuardedTlsOptions = {},
): TLSSocket {
  const port = validPort(target.port);
  const guard = guardedConnectOptions(target.host, resolveAll, { timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS });
  const literal = isIP(guard.host) !== 0;
  // An IP literal carries no SNI (RFC 6066 forbids it); a hostname is its own SNI unless the caller names another one.
  const servername = target.servername ?? (literal ? undefined : guard.host);
  return tlsConnect({
    port,
    host: guard.host,
    lookup: guard.lookup,
    ...(servername === undefined ? {} : { servername }),
    ...(options.timeout === undefined ? {} : { timeout: options.timeout }),
    ...(options.rejectUnauthorized === undefined ? {} : { rejectUnauthorized: options.rejectUnauthorized }),
    ...(options.ALPNProtocols === undefined ? {} : { ALPNProtocols: options.ALPNProtocols }),
    ...(options.minVersion === undefined ? {} : { minVersion: options.minVersion }),
  });
}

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
