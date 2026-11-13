import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import type { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createCompressor, negotiateEncoding } from '../static/compress.ts';
import { buildApp } from './helpers.ts';
import { buildStaticApp } from './staticFixture.ts';
import { createWorkerPool, type WorkerPool } from '../worker/pool.ts';
import { FIXTURE_REGISTRY_MODULE } from './fixtures/module.ts';

const BIG_JS = `${'export const answer = "forty-two";\n'.repeat(120)}console.log("/__TOOLY_BASE__/x");\n`;
const SMALL_JS = 'console.log("small");'.padEnd(500, ' ');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(4096, 7)]);

let dir: string;
let app: Hono;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'tooly-compress-'));
  await mkdir(join(dir, '_astro'));
  await writeFile(join(dir, 'index.html'), `<!doctype html><p>${'hello '.repeat(400)}</p>`);
  await writeFile(join(dir, '_astro', 'big.js'), BIG_JS);
  await writeFile(join(dir, '_astro', 'small.js'), SMALL_JS);
  await writeFile(join(dir, '_astro', 'logo.png'), PNG);
  ({ app } = await buildStaticApp(dir, { API_ENABLED: 'true', API_AUTH: 'none', SERVER_TOOLS: 'true' }));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

interface GetInit {
  method?: string;
  headers?: Record<string, string>;
}
const get = async (path: string, acceptEncoding?: string, init: GetInit = {}): Promise<Response> =>
  await app.request(path, {
    ...(init.method === undefined ? {} : { method: init.method }),
    headers: { ...(acceptEncoding === undefined ? {} : { 'accept-encoding': acceptEncoding }), ...init.headers },
  });
// The expected text after the base placeholder was replaced (empty base becomes "/").
const EXPECTED_JS = BIG_JS.replaceAll('/__TOOLY_BASE__/', '/');

describe('static compression', () => {
  it('serves brotli when br and gzip are both accepted', async () => {
    const res = await get('/_astro/big.js', 'br, gzip');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-encoding')).toBe('br');
    expect(res.headers.get('vary')).toContain('Accept-Encoding');
    const body = Buffer.from(await res.arrayBuffer());
    expect(res.headers.get('content-length')).toBe(String(body.byteLength));
    expect(body.byteLength).toBeLessThan(EXPECTED_JS.length);
    expect(brotliDecompressSync(body).toString('utf8')).toBe(EXPECTED_JS);
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect(res.headers.get('x-request-id')).toBeTruthy();
    const identity = await get('/_astro/big.js');
    for (const name of [
      'x-content-type-options',
      'referrer-policy',
      'content-security-policy',
      'cross-origin-opener-policy',
      'cross-origin-resource-policy',
      'x-frame-options',
      'permissions-policy',
    ]) {
      expect(res.headers.get(name), name).toBeTruthy();
      expect(res.headers.get(name), name).toBe(identity.headers.get(name));
    }
  });

  it('serves gzip when only gzip is accepted', async () => {
    const res = await get('/_astro/big.js', 'gzip');
    expect(res.headers.get('content-encoding')).toBe('gzip');
    expect(gunzipSync(Buffer.from(await res.arrayBuffer())).toString('utf8')).toBe(EXPECTED_JS);
  });

  it('serves identity without Accept-Encoding but still varies', async () => {
    const res = await get('/_astro/big.js');
    expect(res.headers.get('content-encoding')).toBeNull();
    expect(res.headers.get('vary')).toContain('Accept-Encoding');
    expect(await res.text()).toBe(EXPECTED_JS);
  });

  it('honours q-values and identity-only', async () => {
    expect((await get('/_astro/big.js', 'br;q=0, gzip')).headers.get('content-encoding')).toBe('gzip');
    expect((await get('/_astro/big.js', 'identity')).headers.get('content-encoding')).toBeNull();
    expect((await get('/_astro/big.js', 'gzip;q=0.5, br;q=0.9')).headers.get('content-encoding')).toBe('br');
    expect((await get('/_astro/big.js', '*')).headers.get('content-encoding')).toBe('br');
    expect((await get('/_astro/big.js', '*;q=0')).headers.get('content-encoding')).toBeNull();
    expect((await get('/_astro/big.js', 'zstd, deflate')).headers.get('content-encoding')).toBeNull();
    expect((await get('/_astro/big.js', 'br;q=banana')).headers.get('content-encoding')).toBeNull();
    expect((await get('/_astro/big.js', ';;, ,')).headers.get('content-encoding')).toBeNull();
  });

  it('never compresses a small file or a png', async () => {
    for (const path of ['/_astro/small.js', '/_astro/logo.png']) {
      const res = await get(path, 'br, gzip');
      expect(res.headers.get('content-encoding'), path).toBeNull();
    }
    expect(Buffer.from(await (await get('/_astro/logo.png', 'br')).arrayBuffer()).byteLength).toBe(PNG.byteLength);
  });

  it('compresses html reached through a directory index', async () => {
    const res = await get('/', 'br');
    expect(res.headers.get('content-encoding')).toBe('br');
    expect(brotliDecompressSync(Buffer.from(await res.arrayBuffer())).toString()).toContain('hello hello');
  });

  it('answers HEAD with the same headers and no body', async () => {
    const full = await get('/_astro/big.js', 'br');
    const head = await get('/_astro/big.js', 'br', { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    for (const name of ['content-encoding', 'content-length', 'etag', 'vary', 'content-type', 'cache-control']) {
      expect(head.headers.get(name), name).toBe(full.headers.get(name));
    }
  });

  it('gives each encoding its own ETag and honours If-None-Match per encoding', async () => {
    const identity = await get('/_astro/big.js');
    const br = await get('/_astro/big.js', 'br');
    const gz = await get('/_astro/big.js', 'gzip');
    const tags = [identity, br, gz].map((r) => r.headers.get('etag') ?? '');
    expect(new Set(tags).size).toBe(3);
    for (const [tag, ae] of [
      [tags[0], undefined],
      [tags[1], 'br'],
      [tags[2], 'gzip'],
    ] as const) {
      const again = await get('/_astro/big.js', ae, { headers: { 'if-none-match': tag ?? '' } });
      expect(again.status, String(ae)).toBe(304);
      expect(again.headers.get('etag')).toBe(tag);
      expect(again.headers.get('vary')).toContain('Accept-Encoding');
    }
    // A validator from another encoding must not revalidate this one.
    expect((await get('/_astro/big.js', 'br', { headers: { 'if-none-match': tags[2] ?? '' } })).status).toBe(200);
  });

  it('serves 20 concurrent first requests identical bytes', async () => {
    const responses = await Promise.all(Array.from({ length: 20 }, () => get('/', 'gzip')));
    const bodies = await Promise.all(responses.map(async (r) => Buffer.from(await r.arrayBuffer())));
    for (const body of bodies) expect(body.equals(bodies[0] as Buffer)).toBe(true);
    expect(responses.every((r) => r.headers.get('content-encoding') === 'gzip')).toBe(true);
  });
});

describe('createCompressor', () => {
  const body = Buffer.from('a'.repeat(5000));

  it('compresses once per key and encoding under 20 concurrent callers', async () => {
    const br = vi.fn((b: Uint8Array) => Promise.resolve(Buffer.from(b.subarray(0, 10))));
    const compressor = createCompressor({ codecs: { br } });
    const results = await Promise.all(
      Array.from({ length: 20 }, () => compressor.encode('/a.js', body, 'text/javascript', 'br')),
    );
    expect(br).toHaveBeenCalledTimes(1);
    expect(new Set(results.map((r) => r.body)).size).toBe(1);
    await compressor.encode('/b.js', body, 'text/javascript', 'br');
    expect(br).toHaveBeenCalledTimes(2);
  });

  it('logs a failure without the body and serves identity', async () => {
    const error = vi.fn();
    const compressor = createCompressor({
      logger: { error } as never,
      codecs: { gzip: () => Promise.reject(new Error('zlib exploded')) },
    });
    const out = await compressor.encode('/a.js', body, 'text/javascript', 'gzip');
    expect(out.encoding).toBeUndefined();
    expect(out.body).toBe(body);
    expect(error).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(error.mock.calls[0]);
    expect(logged).toContain('/a.js');
    expect(logged).toContain('gzip');
    expect(logged).not.toContain('aaaaa');
  });

  it('retries after a failed compression instead of caching the failure', async () => {
    let calls = 0;
    const compressor = createCompressor({
      logger: { error: vi.fn() } as never,
      codecs: {
        gzip: (b) => (++calls === 1 ? Promise.reject(new Error('transient')) : Promise.resolve(b.subarray(0, 10))),
      },
    });
    expect((await compressor.encode('/a.js', body, 'text/javascript', 'gzip')).encoding).toBeUndefined();
    expect((await compressor.encode('/a.js', body, 'text/javascript', 'gzip')).encoding).toBe('gzip');
  });

  it('serves identity when compression does not shrink the body', async () => {
    const compressor = createCompressor({ codecs: { br: (b) => Promise.resolve(b) } });
    expect((await compressor.encode('/a.js', body, 'text/javascript', 'br')).encoding).toBeUndefined();
  });

  it('negotiates', () => {
    expect(negotiateEncoding(undefined)).toBeUndefined();
    expect(negotiateEncoding('GZIP')).toBe('gzip');
    expect(negotiateEncoding('br;q=1.0, gzip;q=1')).toBe('br');
    expect(negotiateEncoding('gzip;q=1.5')).toBeUndefined();
  });
});

describe('what is never compressed', () => {
  let pool: WorkerPool;
  beforeAll(() => {
    pool = createWorkerPool({ registryModule: FIXTURE_REGISTRY_MODULE, maxThreads: 2 });
  });
  afterAll(async () => {
    await pool.close();
  });

  it('leaves API, internal, config, health and problem responses alone', async () => {
    const { request } = buildApp(pool);
    const big = { text: 'x'.repeat(8000) };
    const json = { 'content-type': 'application/json', 'accept-encoding': 'br, gzip' };
    const cases: Array<{ path: string; init: RequestInit; status: number; minBytes: number }> = [
      { path: '/api/v1/openapi.json', init: {}, status: 200, minBytes: 1024 },
      {
        path: '/api/v1/fixture/echo',
        init: { method: 'POST', body: JSON.stringify(big) },
        status: 200,
        minBytes: 8000,
      },
      {
        path: '/api/v1/fixture/echo-heavy',
        init: { method: 'POST', body: JSON.stringify({ n: 'x' }) },
        status: 400,
        minBytes: 0,
      },
      { path: '/healthz', init: {}, status: 200, minBytes: 0 },
    ];
    for (const { path, init, status, minBytes } of cases) {
      const res = await request(path, { ...init, headers: json });
      const body = await res.text();
      expect(res.status, `${path} ${body.slice(0, 80)}`).toBe(status);
      expect(body.length, path).toBeGreaterThanOrEqual(minBytes);
      expect(res.headers.get('content-encoding'), path).toBeNull();
    }
    // A real server tool route on the app that serves static files too: refused input, never resolved on the network.
    const refused = await app.request('/internal/tools/dns-lookup/lookup', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'accept-encoding': 'br, gzip', host: 'localhost' },
      body: JSON.stringify({ name: 'x'.repeat(8000) }),
    });
    expect(refused.status).toBe(400);
    expect(refused.headers.get('content-encoding')).toBeNull();
    // The static-app routes: config.json, unknown API paths (problem+json) and a missing static file.
    for (const path of ['/config.json', '/api/v1/nope', '/internal/nope', '/does-not-exist.js']) {
      expect((await get(path, 'br, gzip')).headers.get('content-encoding'), path).toBeNull();
    }
    expect((await get('/api/v1/nope', 'br, gzip')).headers.get('content-type')).toContain('application/problem+json');
  });
});
