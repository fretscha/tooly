import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { serve } from '@hono/node-server';
import type { DnsResolver } from '@tooly/core';
import { createFixedDeps } from '@tooly/tools/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../config.ts';
import { Hono } from 'hono';
import type { AppEnv } from '../app.ts';
import { tokenAuth } from '../middleware/auth.ts';
import { createWorkerPool, type WorkerPool } from '../worker/pool.ts';
import { FIXTURE_REGISTRY_MODULE } from './fixtures/module.ts';
import { buildApp } from './helpers.ts';

let pool: WorkerPool;
beforeAll(() => {
  pool = createWorkerPool({ registryModule: FIXTURE_REGISTRY_MODULE, maxThreads: 2 });
});
afterAll(async () => {
  await pool.close();
});

const T = 'test-token';
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const auth = { authorization: `Bearer ${T}` };
const ok = { codec: 'base64', text: 'hi' };
const dns = { name: 'example.com', types: ['A'] };
const fakeResolver: DnsResolver = { resolve: () => Promise.resolve(['93.184.216.34']) };

interface Options {
  apiEnabled?: boolean;
  apiAuth?: 'token' | 'none';
  tokens?: string[];
  serverTools?: boolean;
  toolsDisabled?: string[];
  perMinute?: number;
  maxHeavy?: number;
  trustProxy?: number;
  maxBody?: number;
  basePath?: string;
  timeoutMs?: number;
  socket?: string;
  pool?: WorkerPool;
}

/** Starts from the real defaults (API off) so each test states exactly what it turns on. */
function appWith(o: Options) {
  const env: Record<string, string> = {};
  if (o.apiEnabled) env['API_ENABLED'] = 'true';
  if (o.apiAuth) env['API_AUTH'] = o.apiAuth;
  if (o.tokens) env['API_TOKENS'] = o.tokens.map(sha256).join(',');
  if (o.serverTools) env['SERVER_TOOLS'] = 'true';
  if (o.toolsDisabled) env['TOOLS_DISABLED'] = o.toolsDisabled.join(',');
  if (o.perMinute !== undefined) env['RATE_LIMIT_PER_MIN'] = String(o.perMinute);
  if (o.maxHeavy !== undefined) env['MAX_HEAVY_PER_CLIENT'] = String(o.maxHeavy);
  if (o.trustProxy !== undefined) env['TRUST_PROXY'] = String(o.trustProxy);
  if (o.maxBody !== undefined) env['MAX_BODY_BYTES'] = String(o.maxBody);
  if (o.basePath !== undefined) env['BASE_PATH'] = o.basePath;
  if (o.timeoutMs !== undefined) env['CALL_TIMEOUT_MS'] = String(o.timeoutMs);
  return buildApp(o.pool ?? pool, env, undefined, {
    open: false,
    deps: createFixedDeps({ dns: fakeResolver }),
    socket: o.socket ?? '192.0.2.1',
  });
}

type Problem = { type: string; status: number; detail: string };
const problemOf = async (res: Response) => (await res.json()) as Problem;

describe('route gating', () => {
  it('keeps the API off by default and answers 404 disabled for everything under /api/', async () => {
    const { post, request } = appWith({});
    const res = await post('/api/v1/codec/encode', ok);
    expect(res.status).toBe(404);
    expect(await problemOf(res)).toMatchObject({
      type: 'urn:tooly:problem:disabled',
      detail: 'The API is disabled on this server.',
    });
    expect((await request('/api/anything/else')).status).toBe(404);
    expect((await problemOf(await request('/api/v2/x', { method: 'GET' }))).type).toBe('urn:tooly:problem:disabled');
  });

  it('answers 404 disabled for everything under /internal/ when server tools are off', async () => {
    const { post, request } = appWith({ apiEnabled: true, tokens: [T] });
    const res = await post('/internal/tools/dns-lookup/lookup', dns);
    expect(res.status).toBe(404);
    expect(await problemOf(res)).toMatchObject({
      type: 'urn:tooly:problem:disabled',
      detail: 'Server-side tools are disabled on this server.',
    });
    expect((await request('/internal/whatever')).status).toBe(404);
  });

  it('applies the disabled answers under a base path', async () => {
    const { post } = appWith({ basePath: '/tools' });
    expect((await problemOf(await post('/tools/api/v1/codec/encode', ok))).type).toBe('urn:tooly:problem:disabled');
    expect((await problemOf(await post('/tools/internal/tools/dns-lookup/lookup', dns))).type).toBe(
      'urn:tooly:problem:disabled',
    );
  });

  it('requires a token when the API is on', async () => {
    const app = appWith({ apiEnabled: true, tokens: [T] });
    expect((await app.post('/api/v1/codec/encode', ok)).status).toBe(401);
    expect((await app.post('/api/v1/codec/encode', ok, auth)).status).toBe(200);
    expect((await app.post('/api/v1/codec/encode', ok, { authorization: 'Bearer wrong' })).status).toBe(401);
    expect((await app.post('/api/v1/codec/encode', ok, { authorization: `Basic ${T}` })).status).toBe(401);
  });

  it('serves without a token when apiAuth is none', async () => {
    expect((await appWith({ apiEnabled: true, apiAuth: 'none' }).post('/api/v1/codec/encode', ok)).status).toBe(200);
  });

  it('answers 404 disabled for a disabled tool on both groups, distinct from an unknown tool', async () => {
    const app = appWith({ apiEnabled: true, tokens: [T], serverTools: true, toolsDisabled: ['codec', 'dns-lookup'] });
    for (const [path, body, headers] of [
      ['/api/v1/codec/encode', ok, auth],
      ['/internal/tools/dns-lookup/lookup', dns, {}],
    ] as const) {
      const res = await app.post(path, body, headers);
      expect(res.status, path).toBe(404);
      expect(await problemOf(res), path).toMatchObject({
        type: 'urn:tooly:problem:disabled',
        detail: 'This tool is disabled on this server.',
      });
    }
    const unknown = await app.post('/api/v1/nope/encode', ok, auth);
    expect(unknown.status).toBe(404);
    expect((await problemOf(unknown)).type).toBe('urn:tooly:problem:not-found');
  });

  it('only serves runsOn: server modes through the API when server tools are on', async () => {
    const off = appWith({ apiEnabled: true, tokens: [T] });
    expect((await off.post('/api/v1/dns-lookup/lookup', dns, auth)).status).toBe(404);
    const on = appWith({ apiEnabled: true, tokens: [T], serverTools: true });
    const res = await on.post('/api/v1/dns-lookup/lookup', dns, auth);
    expect(res.status).toBe(200);
  });

  it('serves only runsOn: server modes on the internal route', async () => {
    const app = appWith({ serverTools: true });
    expect((await app.post('/internal/tools/dns-lookup/lookup', dns)).status).toBe(200);
    expect((await app.post('/internal/tools/codec/encode', ok)).status).toBe(404);
    expect((await app.post('/internal/tools/fixture/echo', {})).status).toBe(404);
  });

  it('does not mount the internal route just because the API is on', async () => {
    const app = appWith({ apiEnabled: true, apiAuth: 'none' });
    expect((await problemOf(await app.post('/internal/tools/dns-lookup/lookup', dns))).type).toBe(
      'urn:tooly:problem:disabled',
    );
  });

  it('adds no CORS headers and answers preflights without Access-Control-Allow-Origin', async () => {
    const app = appWith({ apiEnabled: true, tokens: [T], serverTools: true });
    for (const path of ['/api/v1/codec/encode', '/internal/tools/dns-lookup/lookup']) {
      const res = await app.request(path, {
        method: 'OPTIONS',
        headers: {
          origin: 'https://evil.example',
          'access-control-request-method': 'POST',
          'access-control-request-headers': 'authorization,content-type',
        },
      });
      expect(res.headers.get('access-control-allow-origin'), path).toBeNull();
      expect(res.headers.get('access-control-allow-credentials'), path).toBeNull();
      const post = await app.post(path, dns, { ...auth, origin: 'https://evil.example' });
      expect(post.headers.get('access-control-allow-origin'), path).toBeNull();
    }
  });
});

describe('token auth', () => {
  let app: ReturnType<typeof appWith>;
  // Fresh app per test: failed attempts are throttled per client and would otherwise add up across tests.
  beforeEach(() => {
    app = appWith({ apiEnabled: true, tokens: [T, 'second-token'], perMinute: 1000 });
  });
  const call = (headers: Record<string, string>) => app.post('/api/v1/codec/encode', ok, headers);

  it('accepts the scheme case-insensitively and every configured token', async () => {
    expect((await call({ authorization: `bearer ${T}` })).status).toBe(200);
    expect((await call({ authorization: `BEARER ${T}` })).status).toBe(200);
    expect((await call({ authorization: 'Bearer second-token' })).status).toBe(200);
  });

  it.each([
    ['empty token', 'Bearer '],
    ['two spaces', `Bearer  ${T}`],
    ['tab separator', `Bearer\t${T}`],
    ['no scheme', T],
    ['other scheme', `Token ${T}`],
    ['too long (513)', `Bearer ${'a'.repeat(513)}`],
    ['control character', `Bearer ${T}\u0001`],
    ['non-ASCII', `Bearer tést-token`],
    ['embedded space', `Bearer test token`],
    ['wrong length', 'Bearer x'],
    ['non-hex 64 chars', `Bearer ${'z'.repeat(64)}`],
    ['the hash itself', `Bearer ${sha256(T)}`],
  ])('rejects %s', async (_name, authorization) => {
    const res = await call({ authorization });
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toBe('Bearer realm="tooly"');
    expect((await problemOf(res)).type).toBe('urn:tooly:problem:unauthorized');
  });

  it('accepts a 512-character token that is configured', async () => {
    const long = 'k'.repeat(512);
    const a = appWith({ apiEnabled: true, tokens: [long] });
    expect((await a.post('/api/v1/codec/encode', ok, { authorization: `Bearer ${long}` })).status).toBe(200);
  });

  it('answers missing, malformed and wrong tokens with identical bodies and headers', async () => {
    const seen = [];
    for (const headers of [{}, { authorization: 'Basic abc' }, { authorization: 'Bearer wrong-token' }]) {
      const res = await call(headers);
      const copy = Object.fromEntries(
        [...res.headers.entries()].filter(([k]) => k !== 'x-request-id' && !k.startsWith('ratelimit-')),
      );
      seen.push({ status: res.status, headers: copy, body: await res.text() });
    }
    expect(seen[1]).toEqual(seen[0]);
    expect(seen[2]).toEqual(seen[0]);
    expect(JSON.parse(seen[0]?.body ?? '{}')).toMatchObject({ status: 401, detail: 'Authentication is required.' });
  });

  it('never logs the token or its hash', async () => {
    const secret = 'SENTINEL-TOKEN';
    const a = appWith({ apiEnabled: true, tokens: [secret] });
    await a.post('/api/v1/codec/encode', ok, { authorization: `Bearer ${secret}` });
    await a.post('/api/v1/codec/encode', ok, { authorization: `Bearer ${secret}-wrong` });
    expect(a.lines.length).toBeGreaterThan(0);
    const all = a.lines.join('\n');
    expect(all).not.toContain(secret);
    expect(all).not.toContain(sha256(secret));
    expect(all).not.toContain(sha256(secret).slice(0, 16));
  });
});

describe('failed-auth throttling', () => {
  it('answers 429 after 10 failures per minute from one client, even with a correct token', async () => {
    const app = appWith({ apiEnabled: true, tokens: [T], perMinute: 1000 });
    for (let i = 0; i < 10; i++) {
      expect((await app.post('/api/v1/codec/encode', ok, { authorization: 'Bearer wrong' })).status).toBe(401);
    }
    const blocked = await app.post('/api/v1/codec/encode', ok, auth);
    expect(blocked.status).toBe(429);
    expect((await problemOf(blocked)).type).toBe('urn:tooly:problem:rate-limited');
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);
    // Another client is unaffected.
    expect((await app.post('/api/v1/codec/encode', ok, auth, '192.0.2.99')).status).toBe(200);
  });

  it('lets exactly 10 of 30 concurrent bad requests through to a 401 and answers the rest 429', async () => {
    const app = appWith({ apiEnabled: true, tokens: [T], perMinute: 1000 });
    const results = await Promise.all(
      Array.from({ length: 30 }, () => app.post('/api/v1/codec/encode', ok, { authorization: 'Bearer wrong' })),
    );
    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 401)).toHaveLength(10);
    expect(statuses.filter((s) => s === 429)).toHaveLength(20);
  });

  // A valid token only reads the failed-attempt count and never takes a point, so valid requests in flight at the
  // same time cannot exhaust the budget that 10 failures would.
  it('accepts 40 concurrent requests with a valid token from one client', async () => {
    const app = appWith({ apiEnabled: true, tokens: [T], perMinute: 1000 });
    // A light mode: the codec is heavy and would hit the per-client heavy-call cap instead.
    const light = { kind: 'uuid-v4' };
    const results = await Promise.all(Array.from({ length: 40 }, () => app.post('/api/v1/id/generate', light, auth)));
    expect(results.map((r) => r.status)).toEqual(Array.from({ length: 40 }, () => 200));
  });

  it('lifts the block once the window has passed', async () => {
    vi.useFakeTimers();
    try {
      const guarded = new Hono<AppEnv>();
      guarded.use(async (c, next) => {
        c.set('clientKey', '192.0.2.1');
        await next();
      });
      guarded.use(tokenAuth([sha256(T)]));
      guarded.post('/', (c) => c.text('ok'));
      const call = (token: string) =>
        guarded.request('/', { method: 'POST', headers: { authorization: `Bearer ${token}` } });
      for (let i = 0; i < 10; i++) expect((await call('wrong')).status).toBe(401);
      expect((await call(T)).status).toBe(429);
      await vi.advanceTimersByTimeAsync(61_000);
      expect((await call(T)).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not count successful requests', async () => {
    const app = appWith({ apiEnabled: true, tokens: [T], perMinute: 1000 });
    for (let i = 0; i < 30; i++) {
      expect((await app.post('/api/v1/codec/encode', ok, auth)).status).toBe(200);
    }
  });
});

describe('rate limiting', () => {
  it('answers 429 with Retry-After on the call after the limit and reports limit headers', async () => {
    const app = appWith({ apiEnabled: true, apiAuth: 'none', perMinute: 3 });
    const first = await app.post('/api/v1/codec/encode', ok);
    expect(first.headers.get('ratelimit-limit')).toBe('3');
    expect(first.headers.get('ratelimit-remaining')).toBe('2');
    for (let i = 0; i < 2; i++) expect((await app.post('/api/v1/codec/encode', ok)).status).toBe(200);
    const limited = await app.post('/api/v1/codec/encode', ok);
    expect(limited.status).toBe(429);
    expect((await problemOf(limited)).type).toBe('urn:tooly:problem:rate-limited');
    const retry = limited.headers.get('retry-after');
    expect(retry).toMatch(/^[1-9][0-9]*$/);
    expect(Number(retry)).toBeLessThanOrEqual(60);
  });

  it('keeps separate state per createApp call', async () => {
    const a = appWith({ apiEnabled: true, apiAuth: 'none', perMinute: 1 });
    const b = appWith({ apiEnabled: true, apiAuth: 'none', perMinute: 1 });
    expect((await a.post('/api/v1/codec/encode', ok)).status).toBe(200);
    expect((await a.post('/api/v1/codec/encode', ok)).status).toBe(429);
    expect((await b.post('/api/v1/codec/encode', ok)).status).toBe(200);
  });

  it('limits unauthenticated floods before auth runs (IP limiter at perMinute x 5)', async () => {
    const app = appWith({ apiEnabled: true, tokens: [T], perMinute: 1 });
    for (let i = 0; i < 5; i++) expect((await app.post('/api/v1/codec/encode', ok)).status).toBe(401);
    expect((await app.post('/api/v1/codec/encode', ok)).status).toBe(429);
  });

  it('gives each token its own bucket at perMinute once authenticated', async () => {
    const app = appWith({ apiEnabled: true, tokens: [T, 'other-token'], perMinute: 2 });
    const other = { authorization: 'Bearer other-token' };
    for (let i = 0; i < 2; i++) expect((await app.post('/api/v1/codec/encode', ok, auth)).status).toBe(200);
    expect((await app.post('/api/v1/codec/encode', ok, auth)).status).toBe(429);
    expect((await app.post('/api/v1/codec/encode', ok, other)).status).toBe(200);
  });

  it('limits the internal route per client IP at perMinute', async () => {
    const app = appWith({ serverTools: true, perMinute: 2 });
    for (let i = 0; i < 2; i++) expect((await app.post('/internal/tools/dns-lookup/lookup', dns)).status).toBe(200);
    expect((await app.post('/internal/tools/dns-lookup/lookup', dns)).status).toBe(429);
    expect((await app.post('/internal/tools/dns-lookup/lookup', dns, {}, '192.0.2.50')).status).toBe(200);
  });

  describe('client identity', () => {
    it('ignores X-Forwarded-For when no proxy is trusted, so rotating it gains nothing', async () => {
      const app = appWith({ apiEnabled: true, apiAuth: 'none', perMinute: 2 });
      for (let i = 0; i < 2; i++) {
        expect((await app.post('/api/v1/codec/encode', ok, { 'x-forwarded-for': `6.6.6.${String(i)}` })).status).toBe(
          200,
        );
      }
      expect((await app.post('/api/v1/codec/encode', ok, { 'x-forwarded-for': '6.6.6.99' })).status).toBe(429);
    });

    it('gives two clients behind one trusted proxy separate buckets', async () => {
      const app = appWith({ apiEnabled: true, apiAuth: 'none', perMinute: 1, trustProxy: 1, socket: '10.0.0.1' });
      const via = (client: string) => app.post('/api/v1/codec/encode', ok, { 'x-forwarded-for': client });
      expect((await via('203.0.113.1')).status).toBe(200);
      expect((await via('203.0.113.2')).status).toBe(200);
      expect((await via('203.0.113.1')).status).toBe(429);
    });

    it('gives a client that rotates the left-most XFF value no fresh bucket', async () => {
      const app = appWith({ apiEnabled: true, apiAuth: 'none', perMinute: 2, trustProxy: 1, socket: '10.0.0.1' });
      const via = (spoof: string) =>
        app.post('/api/v1/codec/encode', ok, { 'x-forwarded-for': `${spoof}, 203.0.113.1` });
      expect((await via('6.6.6.1')).status).toBe(200);
      expect((await via('6.6.6.2')).status).toBe(200);
      expect((await via('6.6.6.3')).status).toBe(429);
    });

    it('falls back to the socket address when the trusted XFF entry is garbage', async () => {
      const app = appWith({ apiEnabled: true, apiAuth: 'none', perMinute: 1, trustProxy: 1, socket: '10.0.0.1' });
      const via = (value: string) => app.post('/api/v1/codec/encode', ok, { 'x-forwarded-for': value });
      expect((await via('not-an-ip')).status).toBe(200);
      expect((await via('also-garbage')).status).toBe(429);
    });

    it('shares one bucket across an IPv6 /64', async () => {
      const app = appWith({ apiEnabled: true, apiAuth: 'none', perMinute: 2 });
      expect((await app.post('/api/v1/codec/encode', ok, {}, '2001:db8:1:2::1')).status).toBe(200);
      expect((await app.post('/api/v1/codec/encode', ok, {}, '2001:db8:1:2:aaaa::2')).status).toBe(200);
      expect((await app.post('/api/v1/codec/encode', ok, {}, '2001:db8:1:2:bbbb::3')).status).toBe(429);
      expect((await app.post('/api/v1/codec/encode', ok, {}, '2001:db8:1:3::1')).status).toBe(200);
    });

    it('uses the key "unknown" without a socket and still limits', async () => {
      const { app } = appWith({ apiEnabled: true, apiAuth: 'none', perMinute: 1 });
      const call = () =>
        app.request('/api/v1/codec/encode', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(ok),
        });
      expect((await call()).status).toBe(200);
      expect((await call()).status).toBe(429);
    });
  });
});

describe('per-client heavy concurrency cap', () => {
  // The shipped defaults: the pool the server really starts with and the cap loadConfig really defaults to.
  const defaults = loadConfig({}, []);
  let defaultPool: WorkerPool;
  let dir: string;
  beforeAll(() => {
    defaultPool = createWorkerPool({ registryModule: FIXTURE_REGISTRY_MODULE, maxThreads: defaults.workerThreads });
  });
  afterAll(async () => {
    await defaultPool.close();
  });
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'tooly-hold-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const hold = (app: ReturnType<typeof appWith>, id: string, headers: Record<string, string>, socket?: string) =>
    app.post(
      '/api/v1/fixture/hold',
      { marker: join(dir, `${id}.started`), release: join(dir, 'release') },
      headers,
      socket,
    );
  const started = (id: string) =>
    vi.waitFor(
      () => {
        expect(existsSync(join(dir, `${id}.started`))).toBe(true);
      },
      // A cold worker thread on a loaded CI runner needs more than the default second to start. This only waits for
      // the call to be running; it asserts nothing about speed.
      { timeout: 20_000 },
    );
  const release = () => {
    writeFileSync(join(dir, 'release'), '');
  };

  it('rejects the third concurrent heavy call from one client at once and leaves other clients alone, at default sizes', async () => {
    expect(defaults.maxHeavyPerClient).toBe(2);
    expect(defaults.workerThreads).toBe(4);
    const app = appWith({ apiEnabled: true, apiAuth: 'none', perMinute: 1000, pool: defaultPool });
    const first = hold(app, 'a', {}, '192.0.2.10');
    const second = hold(app, 'b', {}, '192.0.2.10');
    // Both are inside worker threads, so both slots are certainly taken.
    await started('a');
    await started('b');
    let settledBeforeThird = 0;
    void first.then(() => {
      settledBeforeThird++;
    });
    void second.then(() => {
      settledBeforeThird++;
    });

    const third = await app.post('/api/v1/fixture/spin', {}, {}, '192.0.2.10');
    expect(settledBeforeThird).toBe(0);
    expect(third.status).toBe(429);
    expect(third.headers.get('retry-after')).toBe('1');
    expect((await problemOf(third)).type).toBe('urn:tooly:problem:rate-limited');

    // The other client's heavy call is served while the first client holds two of the pool's threads.
    const other = await app.post('/api/v1/fixture/echo-heavy', { n: 1 }, {}, '192.0.2.11');
    expect(other.status).toBe(200);

    release();
    expect((await first).status).toBe(200);
    expect((await second).status).toBe(200);
    // Slots are free again.
    expect((await app.post('/api/v1/fixture/echo-heavy', { n: 1 }, {}, '192.0.2.10')).status).toBe(200);
  });

  it('does not apply to inline (non-heavy) modes', async () => {
    const app = appWith({ apiEnabled: true, apiAuth: 'none', maxHeavy: 1, perMinute: 1000 });
    const results = await Promise.all([1, 2, 3].map(() => app.post('/api/v1/fixture/echo', { a: 1 })));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
  });

  it.each([
    ['success', '/api/v1/fixture/echo-heavy', { n: 1 }, 200],
    ['internal error', '/api/v1/fixture/boom-long', {}, 500],
    ['timeout', '/api/v1/fixture/spin', {}, 503],
    ['validation error', '/api/v1/fixture/echo-heavy', { n: 'x' }, 400],
  ])('releases the counter after %s', async (_name, path, body, status) => {
    const app = appWith({ apiEnabled: true, apiAuth: 'none', maxHeavy: 1, timeoutMs: 300, perMinute: 1000 });
    for (let i = 0; i < 3; i++) expect((await app.post(path, body)).status).toBe(status);
  });

  it('keys the cap by token once authenticated', async () => {
    const app = appWith({
      apiEnabled: true,
      tokens: [T, 'other-token'],
      maxHeavy: 1,
      perMinute: 1000,
      pool: defaultPool,
    });
    const other = { authorization: 'Bearer other-token' };
    const first = hold(app, 'a', auth);
    await started('a');
    expect((await app.post('/api/v1/fixture/echo-heavy', { n: 1 }, auth)).status).toBe(429);
    // Same IP, different token: its own allowance.
    expect((await app.post('/api/v1/fixture/echo-heavy', { n: 1 }, other)).status).toBe(200);
    release();
    expect((await first).status).toBe(200);
  });
});

describe('body cap', () => {
  it('rejects a declared Content-Length over the cap with 413 before reading', async () => {
    const app = appWith({ apiEnabled: true, apiAuth: 'none' });
    const res = await app.post('/api/v1/codec/encode', { codec: 'base64', text: 'x'.repeat(1_100_000) });
    expect(res.status).toBe(413);
    expect(await problemOf(res)).toMatchObject({
      type: 'urn:tooly:problem:payload-too-large',
      detail: 'The request body is too large.',
    });
  });

  it('accepts a body under the cap', async () => {
    const app = appWith({ apiEnabled: true, apiAuth: 'none', maxBody: 200 });
    expect((await app.post('/api/v1/codec/encode', ok)).status).toBe(200);
  });

  it('stops a streamed body without Content-Length that exceeds the cap', async () => {
    const app = appWith({ apiEnabled: true, apiAuth: 'none', maxBody: 100 });
    const chunk = new TextEncoder().encode('x'.repeat(60));
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent++ < 10) controller.enqueue(chunk);
        else controller.close();
      },
    });
    const res = await app.request('/api/v1/codec/encode', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      duplex: 'half',
    });
    expect(res.status).toBe(413);
    expect(sent).toBeLessThan(10);
  });

  it('caps the internal route as well', async () => {
    const app = appWith({ serverTools: true, maxBody: 50 });
    const res = await app.post('/internal/tools/dns-lookup/lookup', { name: 'a'.repeat(200) });
    expect(res.status).toBe(413);
  });

  it('answers 401 rather than reading an oversized body from an unauthenticated caller', async () => {
    const app = appWith({ apiEnabled: true, tokens: [T], maxBody: 50 });
    expect((await app.post('/api/v1/codec/encode', { text: 'x'.repeat(500) })).status).toBe(401);
    expect((await app.post('/api/v1/codec/encode', { text: 'x'.repeat(500) }, auth)).status).toBe(413);
  });

  it('enforces the cap on chunked bodies over a real socket and sees the real client address', async () => {
    const { app } = appWith({ apiEnabled: true, apiAuth: 'none', maxBody: 100, perMinute: 2 });
    const server = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' });
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const { port } = server.address() as AddressInfo;
    const send = (chunks: string[]) =>
      new Promise<number>((resolve, reject) => {
        const req = httpRequest(
          {
            host: '127.0.0.1',
            port,
            path: '/api/v1/codec/encode',
            method: 'POST',
            headers: { 'content-type': 'application/json' },
          },
          (res) => {
            res.resume();
            resolve(res.statusCode ?? 0);
          },
        );
        req.on('error', reject);
        for (const chunk of chunks) req.write(chunk);
        req.end();
      });
    try {
      expect(await send(['{"codec":"base64","text":"', 'y'.repeat(300), '"}'])).toBe(413);
      expect(await send(['{"codec":"base64",', '"text":"hi"}'])).toBe(200);
      // Third request from the same socket address exceeds perMinute 2.
      expect(await send(['{"codec":"base64","text":"hi"}'])).toBe(429);
    } finally {
      await new Promise<void>((resolve) =>
        server.close(() => {
          resolve();
        }),
      );
    }
  });
});

describe('internal route origin checks', () => {
  const app = appWith({ serverTools: true, perMinute: 1000 });
  const call = (headers: Record<string, string>) => app.post('/internal/tools/dns-lookup/lookup', dns, headers);

  it('requires application/json (a cross-site form post cannot qualify)', async () => {
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x']) {
      const res = await app.request('/internal/tools/dns-lookup/lookup', {
        method: 'POST',
        headers: { 'content-type': type },
        body: '{}',
      });
      expect(res.status, type).toBe(415);
      expect((await problemOf(res)).type).toBe('urn:tooly:problem:unsupported-media-type');
    }
    const none = await app.request('/internal/tools/dns-lookup/lookup', { method: 'POST', body: '{}' });
    expect(none.status).toBe(415);
  });

  it('answers 405 with Allow: POST for other methods instead of 415', async () => {
    for (const method of ['GET', 'PUT', 'DELETE']) {
      const res = await app.request('/internal/tools/dns-lookup/lookup', { method });
      expect(res.status, method).toBe(405);
      expect(res.headers.get('allow')).toBe('POST');
    }
  });

  it('accepts application/json with parameters', async () => {
    const res = await call({ 'content-type': 'application/json; charset=utf-8' });
    expect(res.status).toBe(200);
  });

  it('allows a non-browser client (no Origin, no Sec-Fetch-Site)', async () => {
    expect((await call({})).status).toBe(200);
  });

  it.each(['cross-site', 'same-site', 'none', 'garbage'])('rejects Sec-Fetch-Site: %s with 403', async (value) => {
    const res = await call({ 'sec-fetch-site': value });
    expect(res.status).toBe(403);
    expect((await problemOf(res)).type).toBe('urn:tooly:problem:forbidden');
  });

  it('allows Sec-Fetch-Site: same-origin', async () => {
    expect((await call({ 'sec-fetch-site': 'same-origin' })).status).toBe(200);
  });

  it('requires a present Origin to match the request origin', async () => {
    expect((await call({ origin: 'http://localhost' })).status).toBe(200);
    for (const origin of ['https://evil.example', 'http://localhost:8081', 'https://localhost', 'null']) {
      const res = await call({ origin });
      expect(res.status, origin).toBe(403);
      expect((await problemOf(res)).type).toBe('urn:tooly:problem:forbidden');
    }
  });

  it('honours X-Forwarded-Proto and X-Forwarded-Host only when a proxy is trusted', async () => {
    const forwarded = { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'tools.example.org' };
    const trusted = appWith({ serverTools: true, trustProxy: 1, perMinute: 1000 });
    const withProxy = (origin: string) =>
      trusted.post('/internal/tools/dns-lookup/lookup', dns, { ...forwarded, origin });
    expect((await withProxy('https://tools.example.org')).status).toBe(200);
    expect((await withProxy('http://localhost')).status).toBe(403);

    // Untrusted: forwarded headers are client-controlled and must not make a foreign origin match.
    expect((await call({ ...forwarded, origin: 'https://tools.example.org' })).status).toBe(403);
    expect((await call({ ...forwarded, origin: 'http://localhost' })).status).toBe(200);
  });

  it('uses the right-most single X-Forwarded-Proto/Host value with several trusted proxies', async () => {
    const trusted = appWith({ serverTools: true, trustProxy: 2, perMinute: 1000 });
    const via = (headers: Record<string, string>) =>
      trusted.post('/internal/tools/dns-lookup/lookup', dns, { origin: 'https://tools.example.org', ...headers });
    // Proxies overwrite these two headers, so one value is the normal case even behind two proxies.
    expect((await via({ 'x-forwarded-proto': 'https', 'x-forwarded-host': 'tools.example.org' })).status).toBe(200);
    // If a proxy appended instead, only the right-most value counts; the left one is client-controlled.
    const appended = { 'x-forwarded-proto': 'http, https', 'x-forwarded-host': 'evil.example, tools.example.org' };
    expect((await via(appended)).status).toBe(200);
    expect(
      (await via({ 'x-forwarded-proto': 'https', 'x-forwarded-host': 'tools.example.org, evil.example' })).status,
    ).toBe(403);
  });
});
