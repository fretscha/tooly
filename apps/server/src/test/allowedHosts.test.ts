import { describe, expect, it } from 'vitest';
import type { WorkerPool } from '../worker/pool.ts';
import { buildApp } from './helpers.ts';

const pool: WorkerPool = { run: () => Promise.reject(new Error('unused')), close: () => Promise.resolve() };
const ok = { a: 1 };

function app(env: Record<string, string>) {
  return buildApp(pool, env);
}

describe('allowed hosts', () => {
  it('accepts any Host when ALLOWED_HOSTS is unset', async () => {
    const { post } = app({});
    expect((await post('/api/v1/fixture/echo', ok, { host: 'anything.example' })).status).toBe(200);
  });

  it('accepts matching hosts case-insensitively, with and without port as configured', async () => {
    const { post } = app({ ALLOWED_HOSTS: 'Tools.Example.org, localhost:8080, [::1]:8080' });
    for (const host of ['tools.example.org', 'TOOLS.example.ORG', 'localhost:8080', '[::1]:8080']) {
      expect((await post('/api/v1/fixture/echo', ok, { host })).status, host).toBe(200);
    }
  });

  it.each(['evil.example', 'tools.example.org:8080', 'localhost', 'localhost:9090', 'tools.example.org.evil.example'])(
    'answers 421 forbidden for host %s',
    async (host) => {
      const { post } = app({ ALLOWED_HOSTS: 'tools.example.org,localhost:8080' });
      const res = await post('/api/v1/fixture/echo', ok, { host });
      expect(res.status).toBe(421);
      expect(await res.json()).toMatchObject({
        type: 'urn:tooly:problem:forbidden',
        detail: 'This host is not served here.',
      });
    },
  );

  it('applies to every route except /healthz, including unknown paths and the internal group', async () => {
    const { request, post } = app({ ALLOWED_HOSTS: 'tools.example.org' });
    const bad = { host: 'evil.example' };
    expect((await request('/healthz', { headers: bad })).status).toBe(200);
    expect((await request('/nowhere', { headers: bad })).status).toBe(421);
    expect((await post('/internal/tools/dns-lookup/lookup', { name: 'a.example' }, bad)).status).toBe(421);
  });

  it('uses X-Forwarded-Host (right-most) only when a proxy is trusted', async () => {
    const trusted = app({ ALLOWED_HOSTS: 'tools.example.org', TRUST_PROXY: '1' });
    expect(
      (
        await trusted.post('/api/v1/fixture/echo', ok, {
          host: 'internal:8080',
          'x-forwarded-host': 'tools.example.org',
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await trusted.post('/api/v1/fixture/echo', ok, {
          host: 'tools.example.org',
          'x-forwarded-host': 'evil.example',
        })
      ).status,
    ).toBe(421);
    const untrusted = app({ ALLOWED_HOSTS: 'tools.example.org' });
    expect(
      (
        await untrusted.post('/api/v1/fixture/echo', ok, {
          host: 'evil.example',
          'x-forwarded-host': 'tools.example.org',
        })
      ).status,
    ).toBe(421);
  });

  it('works under a base path', async () => {
    const { post } = app({ ALLOWED_HOSTS: 'tools.example.org', BASE_PATH: '/t' });
    expect((await post('/t/api/v1/fixture/echo', ok, { host: 'evil.example' })).status).toBe(421);
    expect((await post('/t/api/v1/fixture/echo', ok, { host: 'tools.example.org' })).status).toBe(200);
  });
});
