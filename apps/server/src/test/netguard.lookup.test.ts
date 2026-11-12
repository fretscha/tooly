import { createServer, connect, type AddressInfo, type LookupFunction } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import { BlockedAddressError, createGuardedLookup, resolveAllWith, type ResolveAll } from '../netguard/lookup.ts';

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

  it('checks IP literals directly and never passes them to resolveAll', async () => {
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
