import { request as httpRequest, type ClientRequest } from 'node:http';
import { createServer, connect, type AddressInfo, type LookupFunction } from 'node:net';
import { urlToHttpOptions } from 'node:url';
import { connect as tlsConnect } from 'node:tls';
import { describe, expect, it, vi } from 'vitest';
import {
  assertPublicLiteral,
  BlockedAddressError,
  createGuardedLookup,
  guardedConnectOptions,
  guardedNetConnect,
  guardedTlsConnect,
  resolveAllWith,
  type ResolveAll,
} from '../netguard/lookup.ts';

type Callback = (
  err: NodeJS.ErrnoException | null,
  address: string | { address: string; family: number }[],
  family?: number,
) => void;

interface Outcome {
  err: NodeJS.ErrnoException | null;
  address?: string | { address: string; family: number }[] | undefined;
  family?: number | undefined;
  calls: number;
}

/** Runs the guarded lookup with whatever argument shape Node might pass and records the callback. */
function run(guard: LookupFunction, hostname: string, options?: unknown): Promise<Outcome> {
  return new Promise((resolve, reject) => {
    let calls = 0;
    let first: Omit<Outcome, 'calls'> | undefined;
    const callback: Callback = (err, address, family) => {
      calls += 1;
      first ??= { err, address, family };
    };
    const fn = guard as unknown as (...args: unknown[]) => void;
    try {
      if (options === undefined) fn(hostname, callback);
      else fn(hostname, options, callback);
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    // Give a second (illegal) callback invocation a chance to happen before reporting.
    setTimeout(() => {
      resolve({ ...(first as Omit<Outcome, 'calls'>), calls });
    }, 20);
  });
}

/** Mirrors the brief's `lookup(guard, host)`: resolves with the first address or rejects with the error. */
async function lookup(guard: LookupFunction, hostname: string, options: unknown = {}) {
  const outcome = await run(guard, hostname, options);
  if (outcome.err) throw outcome.err;
  return { address: outcome.address as string, family: outcome.family };
}

const guard = (resolveAll: ResolveAll) => createGuardedLookup(resolveAll);

describe('createGuardedLookup', () => {
  it('resolves a public name', async () => {
    await expect(
      lookup(
        guard(() => Promise.resolve(['93.184.216.34'])),
        'example.com',
      ),
    ).resolves.toMatchObject({
      address: '93.184.216.34',
      family: 4,
    });
  });

  it("blocks the brief's mixed public + loopback pair", async () => {
    await expect(
      lookup(
        guard(() => Promise.resolve(['93.184.216.34', '127.0.0.1'])),
        'mixed.test',
      ),
    ).rejects.toBeInstanceOf(BlockedAddressError);
  });

  it('blocks when ANY answer is non-public (rebinding setup), reporting the first offender', async () => {
    const mixed = guard(() => Promise.resolve(['93.184.216.34', '127.0.0.1', '10.0.0.1']));
    const error = await lookup(mixed, 'mixed.test').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BlockedAddressError);
    expect(error).toMatchObject({ address: '127.0.0.1', hostname: 'mixed.test', reason: 'loopback', code: 'EBLOCKED' });
  });

  it('blocks when the private answer comes first and in all:true mode too', async () => {
    const g = guard(() => Promise.resolve(['10.0.0.1', '93.184.216.34']));
    await expect(lookup(g, 'mixed.test', { all: true })).rejects.toBeInstanceOf(BlockedAddressError);
    await expect(lookup(g, 'mixed.test', { family: 4 })).rejects.toBeInstanceOf(BlockedAddressError);
  });

  it('does not let the family filter hide a private address of the other family', async () => {
    const g = guard(() => Promise.resolve(['93.184.216.34', '::1']));
    await expect(lookup(g, 'dual.test', { family: 4 })).rejects.toBeInstanceOf(BlockedAddressError);
  });

  it('has a message naming host and reason without leaking the resolved address', async () => {
    const error = (await lookup(
      guard(() => Promise.resolve(['10.9.8.7'])),
      'internal.test',
    ).catch((e: unknown) => e)) as Error;
    expect(error.message).toContain('internal.test');
    expect(error.message).toContain('private');
    expect(error.message).not.toContain('10.9.8.7');
    expect(error.name).toBe('BlockedAddressError');
  });

  it('blocks embedded-IPv4 answers that point inward', async () => {
    for (const ip of ['::ffff:127.0.0.1', '64:ff9b::a00:1', '2002:7f00:1::', '2001::1', 'garbage']) {
      await expect(
        lookup(
          guard(() => Promise.resolve([ip])),
          'x.test',
        ),
        ip,
      ).rejects.toBeInstanceOf(BlockedAddressError);
    }
  });

  it('fails with ENOTFOUND on an empty answer', async () => {
    await expect(
      lookup(
        guard(() => Promise.resolve([])),
        'empty.test',
      ),
    ).rejects.toMatchObject({ code: 'ENOTFOUND' });
    await expect(
      lookup(
        guard(() => Promise.resolve([])),
        'empty.test',
      ),
    ).rejects.toThrow();
  });

  it('fails with ENOTFOUND, without leaking resolver text, when the resolver rejects', async () => {
    const g = guard(() => {
      return Promise.reject(Object.assign(new Error('secret resolver 10.1.1.1 exploded'), { code: 'ESERVFAIL' }));
    });
    const error = (await lookup(g, 'broken.test').catch((e: unknown) => e)) as NodeJS.ErrnoException;
    expect(error.code).toBe('ENOTFOUND');
    expect(error).not.toBeInstanceOf(BlockedAddressError);
    expect(error.message).not.toContain('secret');
    expect(error.message).not.toContain('10.1.1.1');
    expect(error.message).toContain('broken.test');
  });

  it('fails the lookup (not the process) when resolveAll throws synchronously', async () => {
    const g = guard(() => {
      throw new Error('sync boom');
    });
    const outcome = await run(g, 'sync.test', {});
    expect(outcome.err).toMatchObject({ code: 'ENOTFOUND' });
    expect(outcome.calls).toBe(1);
  });

  it('classifies IP literals itself when called directly (Node does NOT call lookup for literal hosts)', async () => {
    const resolveAll = vi.fn<ResolveAll>((h) => Promise.resolve([h]));
    const g = guard(resolveAll);
    await expect(lookup(g, '169.254.169.254')).rejects.toBeInstanceOf(BlockedAddressError);
    await expect(lookup(g, '::1')).rejects.toBeInstanceOf(BlockedAddressError);
    await expect(lookup(g, 'fe80::1%eth0')).rejects.toBeInstanceOf(BlockedAddressError);
    await expect(lookup(g, '8.8.8.8')).resolves.toMatchObject({ address: '8.8.8.8', family: 4 });
    await expect(lookup(g, '2606:4700:4700::1111')).resolves.toMatchObject({
      address: '2606:4700:4700::1111',
      family: 6,
    });
    expect(resolveAll).not.toHaveBeenCalled();
  });

  it('resolves exactly once per call and passes the hostname through', async () => {
    const resolveAll = vi.fn<ResolveAll>(() => Promise.resolve(['93.184.216.34']));
    const g = guard(resolveAll);
    await lookup(g, 'example.com');
    expect(resolveAll).toHaveBeenCalledTimes(1);
    expect(resolveAll).toHaveBeenCalledWith('example.com');
    await lookup(g, 'example.com', { all: true });
    expect(resolveAll).toHaveBeenCalledTimes(2);
  });

  // hints and order are deliberately ignored: ordering is the resolver's, and nothing here touches getaddrinfo.
  describe('options shapes', () => {
    const answers = ['93.184.216.34', '2606:4700:4700::1111', '8.8.8.8'];
    const g = guard(() => Promise.resolve([...answers]));

    it('supports (hostname, callback)', async () => {
      const outcome = await run(g, 'x.test');
      expect(outcome).toMatchObject({ err: null, address: '93.184.216.34', family: 4, calls: 1 });
    });

    it('supports an object without all', async () => {
      const outcome = await run(g, 'x.test', { hints: 0 });
      expect(outcome).toMatchObject({ err: null, address: '93.184.216.34', family: 4, calls: 1 });
    });

    it('supports all:true with an array of {address, family}', async () => {
      const outcome = await run(g, 'x.test', { all: true });
      expect(outcome.err).toBeNull();
      expect(outcome.address).toEqual([
        { address: '93.184.216.34', family: 4 },
        { address: '2606:4700:4700::1111', family: 6 },
        { address: '8.8.8.8', family: 4 },
      ]);
      expect(outcome.calls).toBe(1);
    });

    it('supports a numeric family option', async () => {
      expect(await run(g, 'x.test', 6)).toMatchObject({ address: '2606:4700:4700::1111', family: 6 });
      expect(await run(g, 'x.test', 4)).toMatchObject({ address: '93.184.216.34', family: 4 });
      expect(await run(g, 'x.test', 0)).toMatchObject({ address: '93.184.216.34', family: 4 });
    });

    it('filters by family 4 / 6 in all:true mode', async () => {
      const v4 = await run(g, 'x.test', { family: 4, all: true });
      expect(v4.address).toEqual([
        { address: '93.184.216.34', family: 4 },
        { address: '8.8.8.8', family: 4 },
      ]);
      const v6 = await run(g, 'x.test', { family: 6, all: true });
      expect(v6.address).toEqual([{ address: '2606:4700:4700::1111', family: 6 }]);
    });

    it("accepts the legacy 'IPv4' / 'IPv6' family strings", async () => {
      expect(await run(g, 'x.test', { family: 'IPv6' })).toMatchObject({ address: '2606:4700:4700::1111', family: 6 });
      expect(await run(g, 'x.test', { family: 'IPv4', all: true })).toMatchObject({
        address: [
          { address: '93.184.216.34', family: 4 },
          { address: '8.8.8.8', family: 4 },
        ],
      });
    });

    it('fails with ENOTFOUND when no address of the requested family remains', async () => {
      const v4only = guard(() => Promise.resolve(['93.184.216.34']));
      expect((await run(v4only, 'x.test', { family: 6 })).err).toMatchObject({ code: 'ENOTFOUND' });
      expect((await run(v4only, 'x.test', { family: 6, all: true })).err).toMatchObject({ code: 'ENOTFOUND' });
      expect(
        (
          await run(
            guard(() => Promise.resolve(['8.8.8.8'])),
            '2606:4700:4700::1111',
            { family: 4 },
          )
        ).err,
      ).toMatchObject({
        code: 'ENOTFOUND',
      });
    });
  });

  it('hands back exactly the vetted addresses in canonical form', async () => {
    const g = guard(() => Promise.resolve(['2606:4700:4700:0:0:0:0:1111', '2606:4700:4700::1112']));
    const outcome = await run(g, 'x.test', { all: true });
    expect(outcome.address).toEqual([
      { address: '2606:4700:4700::1111', family: 6 },
      { address: '2606:4700:4700::1112', family: 6 },
    ]);
  });

  it('calls back asynchronously and exactly once, even for synchronously settled input', async () => {
    const g = guard(() => Promise.resolve(['93.184.216.34']));
    let sync = true;
    let calledSync = false;
    const done = new Promise<void>((resolve) => {
      (g as unknown as (...a: unknown[]) => void)('x.test', {}, () => {
        calledSync = sync;
        resolve();
      });
    });
    sync = false;
    await done;
    expect(calledSync).toBe(false);

    let literalSync = true;
    let literalCalledSync = false;
    const literalDone = new Promise<void>((resolve) => {
      (g as unknown as (...a: unknown[]) => void)('127.0.0.1', {}, () => {
        literalCalledSync = literalSync;
        resolve();
      });
    });
    literalSync = false;
    await literalDone;
    expect(literalCalledSync).toBe(false);
  });

  it('never calls back twice on any path', async () => {
    const cases: Array<[ResolveAll, string, unknown]> = [
      [() => Promise.resolve(['8.8.8.8']), 'a.test', {}],
      [() => Promise.resolve(['8.8.8.8']), 'a.test', { all: true }],
      [() => Promise.resolve(['127.0.0.1']), 'a.test', {}],
      [() => Promise.resolve([]), 'a.test', {}],
      [() => Promise.reject(new Error('x')), 'a.test', {}],
      [() => Promise.resolve(['8.8.8.8']), '127.0.0.1', {}],
    ];
    for (const [resolveAll, host, options] of cases) {
      expect((await run(guard(resolveAll), host, options)).calls).toBe(1);
    }
  });
});

describe('resolveAllWith', () => {
  const enodata = Object.assign(new Error('queryA ENODATA x'), { code: 'ENODATA' });
  const enotfound = Object.assign(new Error('queryAaaa ENOTFOUND x'), { code: 'ENOTFOUND' });
  const servfail = Object.assign(new Error('queryA ESERVFAIL x'), { code: 'ESERVFAIL' });

  it('merges A and AAAA answers, querying both once with the same name', async () => {
    const resolve4 = vi.fn(() => Promise.resolve(['93.184.216.34']));
    const resolve6 = vi.fn(() => Promise.resolve(['2606:4700:4700::1111']));
    await expect(resolveAllWith({ resolve4, resolve6 })('example.com')).resolves.toEqual([
      '93.184.216.34',
      '2606:4700:4700::1111',
    ]);
    expect(resolve4).toHaveBeenCalledExactlyOnceWith('example.com');
    expect(resolve6).toHaveBeenCalledExactlyOnceWith('example.com');
  });

  it('queries the two families in parallel', async () => {
    const started: string[] = [];
    const release: Array<() => void> = [];
    const slow = (label: string, value: string) => () => {
      started.push(label);
      return new Promise<string[]>((resolve) =>
        release.push(() => {
          resolve([value]);
        }),
      );
    };
    const pending = resolveAllWith({ resolve4: slow('a', '8.8.8.8'), resolve6: slow('aaaa', '2606:4700:4700::1111') })(
      'x',
    );
    await Promise.resolve();
    expect(started).toEqual(['a', 'aaaa']);
    release.forEach((r) => {
      r();
    });
    await expect(pending).resolves.toHaveLength(2);
  });

  it('treats ENODATA / ENOTFOUND of one family as an empty list', async () => {
    const ok = () => Promise.resolve(['8.8.8.8']);
    await expect(resolveAllWith({ resolve4: ok, resolve6: () => Promise.reject(enodata) })('x')).resolves.toEqual([
      '8.8.8.8',
    ]);
    await expect(
      resolveAllWith({
        resolve4: () => Promise.reject(enotfound),
        resolve6: () => Promise.resolve(['2606:4700:4700::1111']),
      })('x'),
    ).resolves.toEqual(['2606:4700:4700::1111']);
  });

  it('returns an empty list when both families have no data', async () => {
    await expect(
      resolveAllWith({ resolve4: () => Promise.reject(enodata), resolve6: () => Promise.reject(enotfound) })('x'),
    ).resolves.toEqual([]);
  });

  it('rejects only when both families fail', async () => {
    await expect(
      resolveAllWith({ resolve4: () => Promise.reject(servfail), resolve6: () => Promise.reject(servfail) })('x'),
    ).rejects.toMatchObject({ code: 'ESERVFAIL' });
    await expect(
      resolveAllWith({
        resolve4: () => Promise.reject(servfail),
        resolve6: () => Promise.resolve(['2606:4700:4700::1111']),
      })('x'),
    ).resolves.toEqual(['2606:4700:4700::1111']);
  });

  it('plugs into createGuardedLookup: a private AAAA beside a public A still blocks', async () => {
    const g = guard(
      resolveAllWith({
        resolve4: () => Promise.resolve(['93.184.216.34']),
        resolve6: () => Promise.resolve(['fd00::1']),
      }),
    );
    await expect(lookup(g, 'rebind.test')).rejects.toBeInstanceOf(BlockedAddressError);
  });
});

describe('integration with net.connect', () => {
  it('refuses to connect to a name that resolves to loopback and never touches the listener', async () => {
    const seen: string[] = [];
    const server = createServer((socket) => {
      seen.push('connection');
      socket.destroy();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    try {
      const error = await new Promise<Error>((resolve, reject) => {
        const socket = connect({ host: 'rebind.test', port, lookup: guard(() => Promise.resolve(['127.0.0.1'])) });
        socket.once('error', resolve);
        socket.once('connect', () => {
          reject(new Error('connected despite the guard'));
        });
      });
      expect(error).toBeInstanceOf(BlockedAddressError);
      expect(error).toMatchObject({ address: '127.0.0.1', hostname: 'rebind.test', code: 'EBLOCKED' });
      // A connection that was merely slow would still be in flight; let the loop turn before asserting.
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(seen).toEqual([]);
    } finally {
      await new Promise<void>((resolve) =>
        server.close(() => {
          resolve();
        }),
      );
    }
  });
});

describe('createGuardedLookup hardening', () => {
  it('turns a non-array resolveAll result into ENOTFOUND, not a TypeError', async () => {
    for (const bad of [undefined, null, '8.8.8.8', 42, { length: 1, 0: '8.8.8.8' }]) {
      const g = guard((() => Promise.resolve(bad)) as unknown as ResolveAll);
      expect((await run(g, 'bad.test', {})).err, typeof bad).toMatchObject({
        code: 'ENOTFOUND',
      });
    }
  });

  it('treats non-string entries as blocked with reason invalid', async () => {
    const g = guard((() => Promise.resolve(['8.8.8.8', 42])) as unknown as ResolveAll);
    const { err } = await run(g, 'odd.test', {});
    expect(err).toBeInstanceOf(BlockedAddressError);
    expect(err).toMatchObject({ reason: 'invalid' });
  });

  it('truncates a very long hostname in the error message to 253 characters', async () => {
    const host = `${'a'.repeat(400)}.test`;
    const { err } = await run(
      guard(() => Promise.resolve(['127.0.0.1'])),
      host,
      {},
    );
    expect(err).toBeInstanceOf(BlockedAddressError);
    expect(err?.message).toContain('a'.repeat(253));
    expect(err?.message).not.toContain('a'.repeat(254));
  });

  describe('timeout', () => {
    it('fails with ETIMEOUT when resolveAll never settles, once', async () => {
      vi.useFakeTimers();
      try {
        const g = createGuardedLookup(() => new Promise<string[]>(() => undefined), { timeoutMs: 1000 });
        const callback = vi.fn();
        (g as unknown as (...a: unknown[]) => void)('slow.test', {}, callback);
        await vi.advanceTimersByTimeAsync(999);
        expect(callback).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(5);
        expect(callback).toHaveBeenCalledTimes(1);
        expect(callback.mock.calls[0]?.[0]).toMatchObject({ code: 'ETIMEOUT' });
        await vi.advanceTimersByTimeAsync(10_000);
        expect(callback).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it('defaults to 5000 ms', async () => {
      vi.useFakeTimers();
      try {
        const g = createGuardedLookup(() => new Promise<string[]>(() => undefined));
        const callback = vi.fn();
        (g as unknown as (...a: unknown[]) => void)('slow.test', {}, callback);
        await vi.advanceTimersByTimeAsync(4999);
        expect(callback).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(2);
        expect(callback.mock.calls[0]?.[0]).toMatchObject({ code: 'ETIMEOUT' });
      } finally {
        vi.useRealTimers();
      }
    });

    it('clears the timer once the lookup settles', async () => {
      vi.useFakeTimers();
      try {
        const g = createGuardedLookup(() => Promise.resolve(['8.8.8.8']), { timeoutMs: 1000 });
        const callback = vi.fn();
        (g as unknown as (...a: unknown[]) => void)('fast.test', {}, callback);
        await vi.advanceTimersByTimeAsync(0);
        expect(callback).toHaveBeenCalledTimes(1);
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });
  });
});

describe('assertPublicLiteral', () => {
  it('throws BlockedAddressError for non-public literals in every spelling Node treats as a literal', () => {
    for (const host of ['127.0.0.1', '::1', '::ffff:127.0.0.1', '169.254.169.254', 'fe80::1%eth0', '10.0.0.1', '::']) {
      expect(() => {
        assertPublicLiteral(host);
      }, host).toThrow(BlockedAddressError);
    }
  });

  it('is a no-op for public literals and for non-literals', () => {
    for (const host of ['8.8.8.8', '2606:4700:4700::1111', 'example.com', 'localhost', '127.1']) {
      expect(() => {
        assertPublicLiteral(host);
      }, host).not.toThrow();
    }
  });
});

describe('guardedConnectOptions', () => {
  it('throws synchronously for a non-public IP literal, naming the reason', () => {
    expect(() => guardedConnectOptions('127.0.0.1', () => Promise.resolve([]))).toThrow(BlockedAddressError);
    try {
      guardedConnectOptions('::ffff:127.0.0.1', () => Promise.resolve([]));
      expect.unreachable();
    } catch (error) {
      expect(error).toMatchObject({ code: 'EBLOCKED', reason: 'ipv4Mapped-embedded-loopback' });
    }
  });

  it('returns the canonical form of a public literal and a lookup', () => {
    const options = guardedConnectOptions('2606:4700:4700:0:0:0:0:1111', () => Promise.resolve([]));
    expect(options.host).toBe('2606:4700:4700::1111');
    expect(typeof options.lookup).toBe('function');
    expect(guardedConnectOptions('8.8.8.8', () => Promise.resolve([])).host).toBe('8.8.8.8');
  });

  it('returns a hostname unchanged, with a lookup that vets it', async () => {
    const options = guardedConnectOptions('example.com', () => Promise.resolve(['93.184.216.34']));
    expect(options.host).toBe('example.com');
    await expect(lookup(options.lookup, 'example.com')).resolves.toMatchObject({ address: '93.184.216.34' });
  });

  it('rejects empty and non-string hosts', () => {
    expect(() => guardedConnectOptions('', () => Promise.resolve([]))).toThrow(TypeError);
    expect(() => guardedConnectOptions(undefined as unknown as string, () => Promise.resolve([]))).toThrow(TypeError);
  });

  it('passes timeoutMs through to the lookup', async () => {
    vi.useFakeTimers();
    try {
      const { lookup: fn } = guardedConnectOptions('slow.test', () => new Promise<string[]>(() => undefined), {
        timeoutMs: 50,
      });
      const callback = vi.fn();
      (fn as unknown as (...a: unknown[]) => void)('slow.test', {}, callback);
      await vi.advanceTimersByTimeAsync(60);
      expect(callback.mock.calls[0]?.[0]).toMatchObject({ code: 'ETIMEOUT' });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('integration: literal hosts bypass lookup, guardedConnectOptions closes that gap', () => {
  async function withListener(body: (port: number, seen: string[]) => Promise<void>) {
    const seen: string[] = [];
    const server = createServer((socket) => {
      seen.push('connection');
      socket.destroy();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      await body((server.address() as AddressInfo).port, seen);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(seen).toEqual([]);
    } finally {
      await new Promise<void>((resolve) =>
        server.close(() => {
          resolve();
        }),
      );
    }
  }

  const noResolve: ResolveAll = () => Promise.resolve([]);

  it('net.connect with loopback literals never gets as far as a socket', async () => {
    await withListener((port) => {
      for (const host of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) {
        expect(() => connect({ port, ...guardedConnectOptions(host, noResolve) }), host).toThrow(BlockedAddressError);
      }
      return Promise.resolve();
    });
  });

  it('tls.connect with loopback literals never gets as far as a socket', async () => {
    await withListener((port) => {
      for (const host of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) {
        expect(() => tlsConnect({ port, ...guardedConnectOptions(host, noResolve) }), host).toThrow(
          BlockedAddressError,
        );
      }
      return Promise.resolve();
    });
  });

  it('a hostname resolving to 127.0.0.1 fails with EBLOCKED via the lookup (net and tls)', async () => {
    await withListener(async (port) => {
      const options = (): ReturnType<typeof guardedConnectOptions> & { port: number } => ({
        port,
        ...guardedConnectOptions('rebind.test', () => Promise.resolve(['127.0.0.1'])),
      });
      const failures = await Promise.all([
        new Promise<Error>((resolve) => connect(options()).once('error', resolve)),
        new Promise<Error>((resolve) => tlsConnect(options()).once('error', resolve)),
      ]);
      for (const error of failures) {
        expect(error).toBeInstanceOf(BlockedAddressError);
        expect(error).toMatchObject({ code: 'EBLOCKED' });
      }
    });
  });
});

describe('error sanitising', () => {
  const callbackError = async (reject: object, host = 'broken.test') => {
    const failure = Object.assign(new Error(), reject);
    const g = guard(() => Promise.reject(failure));
    return (await run(g, host, {})).err as NodeJS.ErrnoException;
  };
  const leaks = (error: NodeJS.ErrnoException, needle: string) =>
    JSON.stringify({ ...error, message: error.message }).includes(needle);

  it("maps a resolver's own ETIMEOUT to the guard's sanitised ETIMEOUT without its text", async () => {
    const error = await callbackError({ code: 'ETIMEOUT', message: 'resolver 10.9.9.53:53 timed out (internal)' });
    expect(error.code).toBe('ETIMEOUT');
    expect(leaks(error, '10.9.9.53')).toBe(false);
    expect(leaks(error, 'internal')).toBe(false);
    expect(error.message).toContain('broken.test');
  });

  it('maps every other resolver failure to ENOTFOUND without its text or fields', async () => {
    const error = await callbackError(
      Object.assign(new Error('secret'), { code: 'ESERVFAIL', syscall: 'queryA', extra: 'x' }),
    );
    expect(error.code).toBe('ENOTFOUND');
    expect(leaks(error, 'secret')).toBe(false);
    expect(Object.keys(error).sort()).toEqual(['code', 'hostname']);
  });

  it('caps the hostname in ENOTFOUND and ETIMEOUT errors at 253 characters', async () => {
    const host = `${'b'.repeat(400)}.test`;
    for (const code of ['ENODATA', 'ETIMEOUT']) {
      const error = await callbackError({ code }, host);
      expect(error.message).not.toContain('b'.repeat(254));
      expect((error as { hostname?: string }).hostname).toHaveLength(253);
    }
    const empty = (
      await run(
        guard(() => Promise.resolve([])),
        host,
        {},
      )
    ).err as NodeJS.ErrnoException;
    expect(empty.message).not.toContain('b'.repeat(254));
  });
});

describe('timeoutMs validation', () => {
  it('requires a finite integer between 1 and 60000', () => {
    for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 31, 60_001, 1.5]) {
      expect(() => createGuardedLookup(() => Promise.resolve([]), { timeoutMs: bad }), String(bad)).toThrow(TypeError);
    }
    for (const good of [1, 5000, 60_000]) {
      expect(() => createGuardedLookup(() => Promise.resolve([]), { timeoutMs: good }), String(good)).not.toThrow();
    }
  });
});

describe('guardedConnectOptions for http(s).request', () => {
  const r: ResolveAll = () => Promise.resolve([]);

  it('strips one pair of brackets around an IPv6 literal (URL.hostname form) before vetting', () => {
    expect(() => guardedConnectOptions('[::1]', r)).toThrow(BlockedAddressError);
    expect(() => guardedConnectOptions('[::ffff:7f00:1]', r)).toThrow(BlockedAddressError);
    const options = guardedConnectOptions('[2606:4700:4700::1111]', r);
    expect(options.host).toBe('2606:4700:4700::1111');
  });

  it('does not strip anything else', () => {
    expect(guardedConnectOptions('[example.com]', r).host).toBe('[example.com]');
    expect(guardedConnectOptions('[[::1]]', r).host).toBe('[[::1]]');
  });

  it('returns a frozen object whose host and hostname are identical', () => {
    for (const input of ['example.com', '8.8.8.8', '[2606:4700:4700::1111]']) {
      const options = guardedConnectOptions(input, r);
      expect(Object.isFrozen(options)).toBe(true);
      expect(options.hostname).toBe(options.host);
    }
  });

  it('the re-reviewer probe: http.request with urlToHttpOptions then the spread throws before any socket', async () => {
    const seen: string[] = [];
    const server = createServer((socket) => {
      seen.push('connection');
      socket.destroy();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    try {
      const url = new URL(`http://[::ffff:127.0.0.1]:${String(port)}/`);
      expect(() => httpRequest({ ...urlToHttpOptions(url), ...guardedConnectOptions(url.hostname, r) })).toThrow(
        BlockedAddressError,
      );
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(seen).toEqual([]);
    } finally {
      await new Promise<void>((resolve) =>
        server.close(() => {
          resolve();
        }),
      );
    }
  });

  it('http.request to a public-looking name that resolves to loopback ends in EBLOCKED', async () => {
    const seen: string[] = [];
    const server = createServer((socket) => {
      seen.push('connection');
      socket.destroy();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    try {
      const error = await new Promise<Error>((resolve) => {
        const req: ClientRequest = httpRequest({
          port,
          path: '/',
          ...guardedConnectOptions('rebind.test', () => Promise.resolve(['127.0.0.1'])),
        });
        req.once('error', resolve);
        req.end();
      });
      expect(error).toBeInstanceOf(BlockedAddressError);
      expect(seen).toEqual([]);
    } finally {
      await new Promise<void>((resolve) =>
        server.close(() => {
          resolve();
        }),
      );
    }
  });
});

describe('guardedNetConnect / guardedTlsConnect', () => {
  const r: ResolveAll = () => Promise.resolve([]);

  async function withListener(body: (port: number) => Promise<void>) {
    const seen: string[] = [];
    const server = createServer((socket) => {
      seen.push('connection');
      socket.destroy();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      await body((server.address() as AddressInfo).port);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(seen).toEqual([]);
    } finally {
      await new Promise<void>((resolve) =>
        server.close(() => {
          resolve();
        }),
      );
    }
  }

  it('throw synchronously for non-public literals, bracketed or not', async () => {
    await withListener((port) => {
      for (const host of ['127.0.0.1', '::1', '[::1]', '::ffff:127.0.0.1']) {
        expect(() => guardedNetConnect({ host, port }, r), `net ${host}`).toThrow(BlockedAddressError);
        expect(() => guardedTlsConnect({ host, port }, r), `tls ${host}`).toThrow(BlockedAddressError);
      }
      return Promise.resolve();
    });
  });

  it('a hostname resolving to 127.0.0.1 ends in EBLOCKED through both helpers', async () => {
    await withListener(async (port) => {
      const resolveLoopback: ResolveAll = () => Promise.resolve(['127.0.0.1']);
      const failures = await Promise.all([
        new Promise<Error>((resolve) =>
          guardedNetConnect({ host: 'rebind.test', port }, resolveLoopback).once('error', resolve),
        ),
        new Promise<Error>((resolve) =>
          guardedTlsConnect({ host: 'rebind.test', port }, resolveLoopback).once('error', resolve),
        ),
      ]);
      for (const error of failures) expect(error).toMatchObject({ code: 'EBLOCKED' });
    });
  });

  it('validate the port', () => {
    for (const port of [0, -1, 65_536, 1.5, Number.NaN, '80' as unknown as number]) {
      expect(() => guardedNetConnect({ host: 'example.com', port }, r), String(port)).toThrow(TypeError);
      expect(() => guardedTlsConnect({ host: 'example.com', port }, r), String(port)).toThrow(TypeError);
    }
  });

  it('connect to a vetted public literal address only via the guard (no SNI for literals, servername defaults to host)', () => {
    // 192.0.2.x is documentation space and therefore blocked: use a public literal but do not wait for the network.
    const net = guardedNetConnect({ host: '8.8.8.8', port: 9 }, r, { timeout: 10 });
    net.destroy();
    const literal = guardedTlsConnect({ host: '8.8.8.8', port: 9 }, r, { rejectUnauthorized: true });
    literal.on('error', () => undefined);
    literal.destroy();
    const named = guardedTlsConnect({ host: 'example.com', port: 9 }, () => Promise.resolve(['93.184.216.34']), {
      minVersion: 'TLSv1.2',
      ALPNProtocols: ['h2'],
    });
    named.on('error', () => undefined);
    named.destroy();
  });
});
