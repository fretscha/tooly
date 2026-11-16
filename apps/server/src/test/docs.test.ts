import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFixedDeps } from '@tooly/tools/testing';
import { createRegistry, defineMode, defineTool, registry as realRegistry } from '@tooly/tools';
import * as v from 'valibot';
import { createApp } from '../app.ts';
import { loadConfig } from '../config.ts';
import { createLogger } from '../logger.ts';
import { loadScalarBundle } from '../api/docs.ts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

const EXPECTED_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const token = 'docs-test-token';
const tokenHash = createHash('sha256').update(token).digest('hex');

const vendorDir = new URL('../../vendor/scalar/', import.meta.url);
const bundlePath = new URL('standalone.js', vendorDir);

describe('docs page', () => {
  it('is static HTML without any absolute URL, inline script or inline style', async () => {
    const res = await buildApp(pool).request('/api/docs');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^text\/html/);
    const html = await res.text();
    expect(html).not.toMatch(/https?:\/\//i);
    expect(html).not.toMatch(/(["'(=\s])\/\/[a-z0-9]/i);
    expect(html).not.toMatch(/\sstyle\s*=/i);
    expect(html).not.toMatch(/<style[\s>]/i);
    for (const script of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
      expect(script[1]?.trim(), 'inline script body').toBe('');
    }
    expect(html).toContain('src="docs/scalar.js"');
    expect(html).toContain('data-url="v1/openapi.json"');
  });

  // Found by the end-to-end suite: without an icon link the browser asks for /favicon.ico, which 404s and logs a
  // console error on every visit. An empty data: icon needs no request and no file, and CSP allows img-src data:.
  it('declares an empty icon so browsers do not request /favicon.ico', async () => {
    const html = await (await buildApp(pool).request('/api/docs')).text();
    expect(html).toContain('<link rel="icon" href="data:," />');
  });

  it('switches off everything in Scalar that would call out', async () => {
    const html = await (await buildApp(pool).request('/api/docs')).text();
    const raw = /data-configuration="([^"]*)"/.exec(html)?.[1] ?? '';
    const config = JSON.parse(raw.replaceAll('&quot;', '"')) as Record<string, unknown>;
    expect(config).toMatchObject({
      telemetry: false,
      withDefaultFonts: false,
      persistAuth: false,
      agent: { disabled: true },
      mcp: { disabled: true },
      showDeveloperTools: 'never',
    });
    expect(config['proxyUrl']).toBe('');
    expect(JSON.stringify(config)).not.toMatch(/https?:/);
  });

  it('sends the strict CSP, with no eval and no remote origin', async () => {
    const { request } = buildApp(pool);
    for (const path of ['/api/docs', '/api/docs/scalar.js']) {
      const csp = (await request(path)).headers.get('content-security-policy');
      expect(csp, path).toBe(EXPECTED_CSP);
      expect(csp).not.toContain('unsafe-eval');
      expect(csp).not.toMatch(/https?:|\*/);
    }
  });

  it('serves the Scalar bundle from disk with a strong ETag and 304 on revalidation', async () => {
    const { request } = buildApp(pool);
    const res = await request('/api/docs/scalar.js');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^text\/javascript/);
    expect(res.headers.get('cache-control')).toBe('public, max-age=3600');
    const etag = res.headers.get('etag') ?? '';
    expect(etag).toMatch(/^"[^"]+"$/);
    expect(Buffer.from(await res.arrayBuffer()).equals(readFileSync(bundlePath))).toBe(true);
    const again = await request('/api/docs/scalar.js', { headers: { 'if-none-match': etag } });
    expect(again.status).toBe(304);
    expect(again.headers.get('etag')).toBe(etag);
    expect(again.headers.get('content-security-policy')).toBe(EXPECTED_CSP);
    expect((await request('/api/docs/scalar.js', { headers: { 'if-none-match': '"other"' } })).status).toBe(200);
  });

  it('answers HEAD with the headers and no body', async () => {
    const { request } = buildApp(pool);
    for (const path of ['/api/docs', '/api/docs/scalar.js']) {
      const get = await request(path);
      const head = await request(path, { method: 'HEAD' });
      expect(head.status, path).toBe(200);
      expect(head.headers.get('content-security-policy'), path).toBe(EXPECTED_CSP);
      expect(head.headers.get('content-type'), path).toBe(get.headers.get('content-type'));
      expect(await head.text(), path).toBe('');
    }
  });

  it('redirects the trailing-slash form to the page', async () => {
    const res = await buildApp(pool).request('/api/docs/');
    expect(res.status).toBe(308);
    expect(res.headers.get('location')).toBe('../docs');
  });

  it('only accepts GET and HEAD on the docs routes', async () => {
    const { request } = buildApp(pool);
    expect((await request('/api/docs', { method: 'POST' })).status).toBe(405);
    expect((await request('/api/docs/', { method: 'POST' })).status).toBe(405);
    expect((await request('/api/docs/scalar.js', { method: 'POST' })).status).toBe(405);
    expect((await request('/api/docs/other.js')).status).toBe(404);
  });

  it('answers 404 "disabled" for every docs route when the API is off', async () => {
    const { request } = buildApp(pool, { API_ENABLED: 'false' });
    for (const path of ['/api/docs', '/api/docs/', '/api/docs/scalar.js', '/api/v1/openapi.json']) {
      const res = await request(path);
      expect(res.status, path).toBe(404);
      expect(((await res.json()) as { type: string }).type, path).toBe('urn:tooly:problem:disabled');
    }
  });

  it('uses only relative URLs under a base path and serves the assets there', async () => {
    const { request } = buildApp(pool, { BASE_PATH: '/tools' });
    const html = await (await request('/tools/api/docs')).text();
    expect(html).toContain('src="docs/scalar.js"');
    expect(html).toContain('data-url="v1/openapi.json"');
    expect(html).not.toMatch(/(src|href|data-url)="\//);
    expect((await request('/tools/api/docs/scalar.js')).status).toBe(200);
    expect((await request('/tools/api/v1/openapi.json')).status).toBe(200);
    expect((await request('/api/docs')).status).toBe(404);
    expect((await request('/tools/api/docs/')).headers.get('location')).toBe('../docs');
  });

  it('refuses hosts that are not allowed, like the rest of the app', async () => {
    const { request } = buildApp(pool, { ALLOWED_HOSTS: 'tooly.example' });
    expect((await request('/api/docs', { headers: { host: 'evil.example' } })).status).toBe(421);
    expect((await request('/api/v1/openapi.json', { headers: { host: 'evil.example' } })).status).toBe(421);
    expect((await request('/api/docs', { headers: { host: 'tooly.example' } })).status).toBe(200);
  });
});

describe('Scalar bundle', () => {
  const bundle = readFileSync(bundlePath, 'utf8');

  // Every host that occurs in the bundle was reviewed. A Scalar upgrade that adds one fails here, so that someone
  // checks whether it is contacted without user action. The hosts below are inert because the page configuration
  // switches off telemetry, hosted fonts, the proxy, the agent, MCP and developer tools (see the previous tests),
  // or because they are only links, licence headers, schema namespaces, placeholder example data or sample values.
  const REVIEWED_HOSTS = new Set([
    'api.example.com',
    'api-hub.com',
    'api.scalar.com',
    'app.cal.com',
    'app.loops.so',
    'apidocumentation.com',
    'avatars.githubusercontent.com',
    'byte-craft.io',
    'client.scalar.com',
    'cloud-nest.org',
    'cloud.google.com',
    'code-base.dev',
    'dashboard.scalar.com',
    'data-flow.co',
    'dev-portal.net',
    'developer.mozilla.org',
    'developers.cloudflare.com',
    'discord.gg',
    'docs.scalar.com',
    'editor.scalar.com',
    'example.com',
    'fonts.scalar.com',
    'galaxy.scalar.com',
    'github.com',
    'html.spec.whatwg.org',
    'json-schema.org',
    'loremflickr.com',
    'my-app.io',
    'open-source.dev',
    'picsum.photos',
    'proxy.scalar.com',
    'registry.scalar.com',
    'scalar.cal.com',
    'scalar.com',
    'tailwindcss.com',
    'tech-wave.net',
    'test-site.org',
    'unhead.unjs.io',
    'vuejs.org',
    'web-pulse.io',
    'www.ibm.com',
    'www.scalar.com',
    'www.w3.org',
    'x.com',
    // Sample server URLs in Scalar's own code, never requested by the page.
    'localhost',
    '127.0.0.1',
    // A throwaway base so that `new URL()` can parse relative references; never requested.
    'scratch',
  ]);

  it('mentions no host that has not been reviewed', () => {
    const hosts = new Set([...bundle.matchAll(/https?:\/\/([A-Za-z0-9][A-Za-z0-9.-]*[A-Za-z0-9])/g)].map((m) => m[1]));
    const unreviewed = [...hosts].filter((h) => h !== undefined && !REVIEWED_HOSTS.has(h));
    expect(unreviewed).toEqual([]);
  });

  it('still understands the options the page relies on', () => {
    // Distinctive schema definitions rather than bare names: option names also occur in translation strings. MCP
    // and the agent are matched by the shape of their option objects; if a Scalar upgrade changes them, the
    // browser check in the task report is the fallback.
    const markers: Record<string, RegExp> = {
      telemetry: /telemetry:\w+\(\{default:!0/,
      withDefaultFonts: /withDefaultFonts:\w+\(\{default:!0/,
      hideClientButton: /hideClientButton:\w+\(\{default:!1/,
      persistAuth: /persistAuth:\w+\(\{default:!1/,
      proxyUrl: /proxyUrl:\w+\(/,
      showDeveloperTools: /showDeveloperTools:\w+\(/,
      agent: /agent:\w+\(\w+\(\{key:/,
      mcp: /mcp:\w+\(\w+\(\{name:/,
    };
    for (const [option, marker] of Object.entries(markers)) expect(bundle, option).toMatch(marker);
  });

  it('is the vendored file, verified against VENDORED.json at load', () => {
    const record = JSON.parse(readFileSync(new URL('VENDORED.json', vendorDir), 'utf8')) as { sha256: string };
    expect(createHash('sha256').update(bundle).digest('hex')).toBe(record.sha256);
    expect(loadScalarBundle().equals(Buffer.from(bundle))).toBe(true);
  });

  it('ships the upstream MIT licence and records where it came from', () => {
    const licence = readFileSync(new URL('LICENSE', vendorDir), 'utf8');
    expect(licence).toContain('Permission is hereby granted');
    expect(licence).toMatch(/^Copyright/m);
    const record = JSON.parse(readFileSync(new URL('VENDORED.json', vendorDir), 'utf8')) as Record<string, string>;
    expect(record['sourceCommit']).toMatch(/^[0-9a-f]{40}$/);
    expect(['gitHead', 'provenance']).toContain(record['sourceCommitFrom']);
    expect(record['licenseSource']).toBe(
      `https://raw.githubusercontent.com/scalar/scalar/${record['sourceCommit'] ?? ''}/LICENSE`,
    );
    const notices = readFileSync(new URL('THIRD_PARTY_NOTICES.md', vendorDir), 'utf8');
    expect(notices).toContain('Yuxi (Evan) You and Vue contributors');
    expect(notices).toContain('focus-trap');
  });

  it('refuses a tampered copy', () => {
    const dir = mkdtempSync(join(tmpdir(), 'scalar-tamper-'));
    try {
      cpSync(new URL('.', vendorDir), dir, { recursive: true });
      writeFileSync(join(dir, 'standalone.js'), `${bundle}\n// tampered`);
      expect(() => loadScalarBundle(dir)).toThrow(/does not match VENDORED\.json/);
      expect(() => loadScalarBundle(dir)).not.toThrow(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('pinned Scalar hash', () => {
  it('refuses a bundle that does not match an explicitly supplied hash, whatever VENDORED.json says', () => {
    expect(() => loadScalarBundle(undefined, '0'.repeat(64))).toThrow(/does not match VENDORED\.json/);
  });
});

describe('route gating', () => {
  it('serves the OpenAPI document without a token, but the tool routes still need one', async () => {
    const { request, post } = buildApp(pool, { API_AUTH: 'token', API_TOKENS: tokenHash });
    const doc = await request('/api/v1/openapi.json');
    expect(doc.status).toBe(200);
    expect(doc.headers.get('content-type')).toBe('application/json');
    expect(doc.headers.get('cache-control')).toBe('no-cache');
    expect((await request('/api/docs')).status).toBe(200);
    expect((await post('/api/v1/codec/encode', { codec: 'base64', text: 'hi' })).status).toBe(401);
    expect((await request('/api/v1/codec/encode')).status).toBe(401);
    // The document path must not become a tool call that skips auth.
    expect((await post('/api/v1/openapi.json', {})).status).toBe(401);
    expect((await post('/api/v1/openapi.json', {}, { authorization: `Bearer ${token}` })).status).toBe(404);
    expect((await post('/api/v1/openapi.json/x', {}, { authorization: `Bearer ${token}` })).status).toBe(404);
    const withToken = { headers: { authorization: `Bearer ${token}` } };
    expect((await request('/api/v1/openapi.json', { method: 'PUT', ...withToken })).status).toBe(404);
  });

  it('keeps "openapi.json" from being a tool or a mode', async () => {
    const { post } = buildApp(pool);
    expect((await post('/api/v1/openapi.json/lookup', {})).status).toBe(404);
    expect((await post('/api/v1/codec/openapi.json', {})).status).toBe(404);
  });

  it('applies the per-client flood limit to the docs routes', async () => {
    const { request } = buildApp(pool, { RATE_LIMIT_PER_MIN: '2' }, undefined, { socket: '203.0.113.9' });
    expect((await request('/api/v1/openapi.json')).status).toBe(200);
    expect((await request('/api/docs')).status).toBe(200);
    expect((await request('/api/docs/scalar.js')).status).toBe(429);
  });
});

describe('served OpenAPI document', () => {
  it('injects the server URL from the base path and honours the config', async () => {
    const root = (await (await buildApp(pool).request('/api/v1/openapi.json')).json()) as {
      servers: unknown;
      paths: Record<string, unknown>;
    };
    expect(root.servers).toEqual([{ url: '/' }]);
    const based = buildApp(pool, { BASE_PATH: '/tools', SERVER_TOOLS: 'false', TOOLS_DISABLED: 'fixture' });
    const doc = (await (await based.request('/tools/api/v1/openapi.json')).json()) as typeof root;
    expect(doc.servers).toEqual([{ url: '/tools' }]);
    expect(Object.keys(doc.paths).some((p) => p.includes('/fixture/'))).toBe(false);
    expect(Object.keys(doc.paths)).not.toContain('/api/v1/dns-lookup/lookup');
    expect(Object.keys(doc.paths)).toContain('/api/v1/codec/encode');
  });
});

describe('document and mounted routes', () => {
  const build = (r: typeof realRegistry, env: Record<string, string>) => {
    const config = loadConfig(
      { API_ENABLED: 'true', API_AUTH: 'none', RATE_LIMIT_PER_MIN: '100000', ...env },
      r.tools.map((t) => t.slug),
    );
    return createApp({
      config,
      registry: r,
      deps: createFixedDeps(),
      pool,
      logger: createLogger({ level: 'silent' }),
    });
  };

  it('fails at construction for a mode whose input cannot be expressed', () => {
    const bad = createRegistry([
      defineTool({
        slug: 'probe',
        name: 'Probe',
        description: 'x',
        category: 'validate',
        keywords: [],
        aliases: [],
        modes: [
          defineMode({
            id: 'bad',
            title: 'Bad',
            input: v.object({ weird: v.custom<string>(() => true) }),
            output: v.object({}),
            example: { weird: 'a' },
            runsOn: 'browser',
            run: () => ({}),
          }),
        ],
      }),
    ]);
    expect(() => build(bad, {})).toThrow(/probe\/bad.*weird/);
  });

  it('documents exactly the routes that are mounted', async () => {
    const app = build(realRegistry, { SERVER_TOOLS: 'false', TOOLS_DISABLED: 'jwt' });
    const doc = (await (await app.request('/api/v1/openapi.json')).json()) as { paths: Record<string, unknown> };
    const documented = new Set(Object.keys(doc.paths));
    const everything = realRegistry.apiModes().map(({ tool, mode }) => `/api/v1/${tool.slug}/${mode.id}`);
    const reachable = new Set<string>();
    for (const path of everything) {
      const res = await app.request(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
      if (res.status !== 404) reachable.add(path);
    }
    expect(documented).toEqual(reachable);
    expect(documented.size).toBeGreaterThan(0);
    expect(documented.size).toBeLessThan(everything.length);
  });
});

describe('docs bundle compression', () => {
  it('serves the Scalar bundle compressed, with a distinct ETag per encoding', async () => {
    const { brotliDecompressSync, gunzipSync } = await import('node:zlib');
    const { request } = buildApp(pool);
    const original = readFileSync(bundlePath);
    const identity = await request('/api/docs/scalar.js');
    const br = await request('/api/docs/scalar.js', { headers: { 'accept-encoding': 'br, gzip' } });
    const gz = await request('/api/docs/scalar.js', { headers: { 'accept-encoding': 'gzip' } });
    expect(br.headers.get('content-encoding')).toBe('br');
    expect(gz.headers.get('content-encoding')).toBe('gzip');
    expect(br.headers.get('vary')).toContain('Accept-Encoding');
    const brBody = Buffer.from(await br.arrayBuffer());
    expect(br.headers.get('content-length')).toBe(String(brBody.byteLength));
    expect(brBody.byteLength).toBeLessThan(original.byteLength);
    expect(brotliDecompressSync(brBody).equals(original)).toBe(true);
    expect(gunzipSync(Buffer.from(await gz.arrayBuffer())).equals(original)).toBe(true);
    const tags = [identity, br, gz].map((r) => r.headers.get('etag'));
    expect(new Set(tags).size).toBe(3);
    const again = await request('/api/docs/scalar.js', {
      headers: { 'accept-encoding': 'br', 'if-none-match': tags[1] ?? '' },
    });
    expect(again.status).toBe(304);
    expect(again.headers.get('content-security-policy')).toBe(EXPECTED_CSP);
  });
});
