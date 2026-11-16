import { HTTPException } from 'hono/http-exception';
import { Writable } from 'node:stream';
import { createFixedDeps } from '@tooly/tools/testing';
import { registry } from '@tooly/tools';
import { describe, expect, it } from 'vitest';
import { createApp, type AppDeps } from '../app.ts';
import { loadConfig } from '../config.ts';
import { createLogger } from '../logger.ts';
import type { WorkerPool } from '../worker/pool.ts';

const pool: WorkerPool = { run: () => Promise.reject(new Error('unused')), close: () => Promise.resolve() };

function build(env: Record<string, string> = {}, extend?: AppDeps['extend']) {
  const lines: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _enc, cb) {
      lines.push(chunk.toString());
      cb();
    },
  });
  // Open API so the 404 and extension tests below reach the unknown-tool path instead of the disabled-API answer.
  const config = loadConfig(
    { API_ENABLED: 'true', API_AUTH: 'none', ...env },
    registry.tools.map((t) => t.slug),
  );
  const app = createApp({
    config,
    registry,
    deps: createFixedDeps(),
    pool,
    logger: createLogger({ level: 'info', destination }),
    ...(extend ? { extend } : {}),
  });
  return { app, lines };
}

const expectedHeaders = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "frame-ancestors 'none'",
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=(self), microphone=(self), geolocation=()',
};

describe('createApp', () => {
  it('serves /healthz with security headers and no HSTS', async () => {
    const { app } = build();
    const res = await app.request('/healthz');
    expect(res.status).toBe(200);
    for (const [name, value] of Object.entries(expectedHeaders)) {
      expect(res.headers.get(name), name).toBe(value);
    }
    expect(res.headers.get('strict-transport-security')).toBeNull();
  });

  it('keeps /healthz at the root when a base path is set', async () => {
    const { app } = build({ BASE_PATH: '/tools' });
    expect((await app.request('/healthz')).status).toBe(200);
    expect((await app.request('/tools/healthz')).status).toBe(404);
  });

  it('returns a 404 problem with security headers inside and outside the base path', async () => {
    const { app } = build({ BASE_PATH: '/tools' });
    for (const path of ['/tools/api/v1/unknown/x', '/elsewhere']) {
      const res = await app.request(path, { method: 'POST' });
      expect(res.status).toBe(404);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(((await res.json()) as { type: string }).type).toBe('urn:tooly:problem:not-found');
    }
  });

  it('returns 404 problem for unknown paths with an empty base path', async () => {
    const { app } = build();
    const res = await app.request('/api/v1/unknown/x', { method: 'POST' });
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
  });

  it('lets extend add routes under the base path before the catch-all', async () => {
    const { app } = build({ BASE_PATH: '/tools' }, (base) => base.get('/ping', (c) => c.text('pong')));
    expect(await (await app.request('/tools/ping')).text()).toBe('pong');
  });

  it('keeps a handler-set policy and appends frame-ancestors only when it lacks one', async () => {
    const { app } = build({}, (base) => {
      base.get('/own', (c) => c.text('x', 200, { 'Content-Security-Policy': "default-src 'none'" }));
      base.get('/framed', (c) =>
        c.text('x', 200, { 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'self'" }),
      );
    });
    expect((await app.request('/own')).headers.get('content-security-policy')).toBe(
      "default-src 'none'; frame-ancestors 'none'",
    );
    expect((await app.request('/framed')).headers.get('content-security-policy')).toBe(
      "default-src 'none'; frame-ancestors 'self'",
    );
  });

  it('hides internal error details but logs them', async () => {
    const { app, lines } = build({}, (base) =>
      base.get('/boom', () => {
        throw new Error('SENTINEL-INTERNAL', { cause: new Error('SENTINEL-CAUSE') });
      }),
    );
    const res = await app.request('/boom');
    const text = await res.text();
    expect(res.status).toBe(500);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(text).not.toContain('SENTINEL');
    expect(JSON.parse(text)).toMatchObject({
      type: 'urn:tooly:problem:internal',
      status: 500,
      detail: 'An unexpected error occurred.',
    });
    const logged = lines.join('');
    expect(logged).toContain('SENTINEL-INTERNAL');
    expect(logged).toContain(res.headers.get('x-request-id'));
  });

  it('logs one line per request without the query string and ignores incoming request ids', async () => {
    const { app, lines } = build();
    const res = await app.request('/healthz?secret=SENTINEL-QUERY', { headers: { 'x-request-id': 'attacker-id' } });
    const id = res.headers.get('x-request-id');
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(id).not.toBe('attacker-id');
    const logged = lines.join('');
    expect(logged).not.toContain('SENTINEL-QUERY');
    expect(logged).not.toContain('attacker-id');
    const entries = lines.map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ requestId: id, method: 'GET', path: '/healthz', status: 200 });
    expect(typeof entries[0]?.durationMs).toBe('number');
  });

  it('sets x-request-id on raw Response returns', async () => {
    const { app } = build({}, (base) => base.get('/raw', () => new Response('raw')));
    const res = await app.request('/raw');
    expect(res.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('maps HTTPException to a generic problem with its status, logged at warn', async () => {
    const { app, lines } = build({}, (base) => {
      base.get('/big', () => {
        throw new HTTPException(413, { message: 'SENTINEL-HTTPEX' });
      });
      base.get('/bad', () => {
        throw new HTTPException(400, { message: 'SENTINEL-HTTPEX' });
      });
    });
    const big = await app.request('/big');
    const bigText = await big.text();
    expect(big.status).toBe(413);
    expect(big.headers.get('content-type')).toContain('application/problem+json');
    expect(JSON.parse(bigText)).toMatchObject({ type: 'urn:tooly:problem:payload-too-large', status: 413 });
    expect(bigText).not.toContain('SENTINEL');
    const bad = await app.request('/bad');
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { type: string }).type).toBe('urn:tooly:problem:validation');
    const warns = lines.map((l) => JSON.parse(l) as { level: number; msg: string }).filter((e) => e.msg !== 'request');
    expect(warns.length).toBeGreaterThan(0);
    expect(warns.every((e) => e.level === 40)).toBe(true);
  });
});
