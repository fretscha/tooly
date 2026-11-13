import { createHash } from 'node:crypto';
import type { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFixture, buildStaticApp, LOGO_BYTES, type Fixture } from './staticFixture.ts';

let fx: Fixture;
beforeAll(async () => {
  fx = await createFixture();
});
afterAll(async () => {
  await fx.cleanup();
});

const appAt = async (base: string, env: Record<string, string> = {}, extend?: (b: Hono) => void) =>
  (await buildStaticApp(fx.root, { ...(base ? { BASE_PATH: base } : {}), ...env }, extend)).app;
const text = async (app: Hono, path: string, init?: RequestInit) => await (await app.request(path, init)).text();
const json = async (app: Hono, path: string) => (await app.request(path)).json();
const HTML = { headers: { accept: 'text/html,application/xhtml+xml' } };

describe('brief examples', () => {
  it('rewrites the base into served html', async () => {
    expect(await text(await appAt('/tools'), '/tools/')).toContain('src="/tools/_astro/a.js"');
    expect(await text(await appAt(''), '/')).toContain('src="/_astro/a.js"');
  });

  it('answers 404 outside the base path and redirects the bare base', async () => {
    const app = await appAt('/tools');
    expect((await app.request('/')).status).toBe(404);
    expect((await app.request('/tools')).headers.get('location')).toBe('/tools/');
  });

  it('redirects legacy alias slugs with 308', async () => {
    const r = await (await appAt('/tools')).request('/tools/json-to-yaml-converter');
    expect(r.status).toBe(308);
    expect(r.headers.get('location')).toBe('/tools/format?mode=convert&from=json&to=yaml');
  });

  it('redirects legacy alias slugs under the German prefix to the German tool page', async () => {
    const r = await (await appAt('/tools')).request('/tools/de/json-to-yaml-converter');
    expect(r.status).toBe(308);
    expect(r.headers.get('location')).toBe('/tools/de/format?mode=convert&from=json&to=yaml');
    expect((await (await appAt('')).request('/de/jwt-parser')).headers.get('location')).toBe('/de/jwt?mode=decode');
    // Only real locale prefixes: any other first segment is a plain path, not an alias.
    expect((await (await appAt('')).request('/fr/json-to-yaml-converter')).status).toBe(404);
    expect((await (await appAt('')).request('/de/nope')).status).toBe(404);
  });

  it('serves hashed assets as immutable javascript', async () => {
    const app = await appAt('');
    expect((await app.request('/_astro/a.js')).headers.get('cache-control')).toContain('immutable');
    expect((await app.request('/_astro/a.js')).headers.get('content-type')).toContain('javascript');
  });

  it('answers config.json with the public shape and no token hashes', async () => {
    expect(await json(await appAt(''), '/config.json')).toEqual({
      basePath: '',
      serverTools: false,
      apiEnabled: false,
      toolsDisabled: [],
      customLinks: [],
      defaultLocale: 'en',
    });
    const hash = 'b'.repeat(64);
    const withTokens = await appAt('', { API_ENABLED: 'true', API_TOKENS: hash });
    expect(JSON.stringify(await json(withTokens, '/config.json'))).not.toContain(hash);
  });

  it('returns 404 for unknown paths', async () => {
    expect((await (await appAt('')).request('/nope')).status).toBe(404);
  });
});

describe('rule 4: config.json', () => {
  it('is no-store JSON on GET and HEAD under the base and wins over a build file', async () => {
    const app = await appAt('/tools');
    const r = await app.request('/tools/config.json');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('content-type')).toBe('application/json; charset=utf-8');
    const served = (await r.json()) as { basePath: string; sentinel?: string };
    expect(served.basePath).toBe('/tools');
    expect(served.sentinel).toBeUndefined();
    const h = await app.request('/tools/config.json', { method: 'HEAD' });
    expect(h.status).toBe(200);
    expect(await h.text()).toBe('');
  });
});

describe('rule 5: alias redirects', () => {
  it('accepts a .html suffix, ignores the query and uses manifest order', async () => {
    const app = await appAt('');
    const r = await app.request('/json-minify.html?x=1');
    expect(r.status).toBe(308);
    expect(r.headers.get('location')).toBe('/format?mode=convert&from=json&to=json&indent=0');
  });

  it('redirects HEAD and ignores POST', async () => {
    const app = await appAt('');
    expect((await app.request('/json-viewer', { method: 'HEAD' })).status).toBe(308);
    expect((await app.request('/json-viewer', { method: 'POST' })).status).toBe(404);
  });

  it('still redirects an alias of a disabled tool', async () => {
    const app = await appAt('', { TOOLS_DISABLED: 'format' });
    expect((await app.request('/json-viewer')).status).toBe(308);
  });

  it('does not treat nested paths as aliases', async () => {
    expect((await (await appAt('')).request('/x/json-viewer')).status).toBe(404);
  });
});

describe('rule 6: static files', () => {
  it('looks up exact, directory index and extensionless .html', async () => {
    const app = await appAt('');
    expect(await text(app, '/codec')).toContain('<h1>codec /x</h1>');
    expect(await text(app, '/de/')).toContain('deutsch');
    expect((await app.request('/codec.html')).status).toBe(200);
    expect((await app.request('/_astro/')).status).toBe(404);
  });

  it('redirects a directory without slash to its index, from the map key only', async () => {
    const app = await appAt('/tools');
    const r = await app.request('/tools/de');
    expect(r.status).toBe(308);
    expect(r.headers.get('location')).toBe('/tools/de/');
    expect((await app.request('/tools/_astro')).status).toBe(404);
    expect((await app.request('/tools/nothing')).status).toBe(404);
  });

  it('answers the 404 page itself with status 404', async () => {
    const app = await appAt('');
    for (const p of ['/404', '/404.html']) {
      const r = await app.request(p);
      expect(r.status, p).toBe(404);
      expect(await r.text()).toContain('not found');
      expect(r.headers.get('cache-control')).toBe('no-cache');
    }
  });

  it('is case sensitive', async () => {
    expect((await (await appAt('')).request('/Codec')).status).toBe(404);
  });

  it('sets caching headers and a strong etag over the served bytes', async () => {
    const app = await appAt('');
    const js = await app.request('/_astro/a.js');
    expect(js.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    const body = Buffer.from(await js.arrayBuffer());
    expect(js.headers.get('etag')).toBe(`"${createHash('sha256').update(body).digest('hex').slice(0, 32)}"`);
    const page = await app.request('/codec');
    expect(page.headers.get('cache-control')).toBe('no-cache');
    expect(page.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(page.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('serves binaries untouched', async () => {
    const r = await (await appAt('/tools')).request('/tools/_astro/logo.png');
    expect(Buffer.from(await r.arrayBuffer()).equals(LOGO_BYTES)).toBe(true);
    expect(r.headers.get('content-type')).toBe('image/png');
  });

  it('answers conditional requests with 304 and the same caching headers', async () => {
    const app = await appAt('');
    const first = await app.request('/_astro/a.js');
    const etag = first.headers.get('etag') ?? '';
    for (const inm of [etag, `W/${etag}`, `"zzz", ${etag}`, '*']) {
      const r = await app.request('/_astro/a.js', { headers: { 'if-none-match': inm } });
      expect(r.status, inm).toBe(304);
      expect(await r.text()).toBe('');
      expect(r.headers.get('etag')).toBe(etag);
      expect(r.headers.get('cache-control')).toContain('immutable');
    }
    const miss = await app.request('/_astro/a.js', { headers: { 'if-none-match': '"other"' } });
    expect(miss.status).toBe(200);
    const page = await app.request('/codec', {
      headers: { 'if-none-match': (await app.request('/codec')).headers.get('etag') ?? '' },
    });
    expect(page.headers.get('cache-control')).toBe('no-cache');
  });

  it('answers HEAD with headers and no body, and ignores Range', async () => {
    const app = await appAt('');
    const h = await app.request('/_astro/a.js', { method: 'HEAD' });
    expect(h.status).toBe(200);
    expect(h.headers.get('etag')).toBeTruthy();
    expect(await h.text()).toBe('');
    const r = await app.request('/_astro/a.js', { headers: { range: 'bytes=0-3' } });
    expect(r.status).toBe(200);
  });

  it('never lists directories, serves dotfiles or follows links', async () => {
    const app = await appAt('');
    for (const p of ['/_astro', '/.secret', '/linked.txt', '/linked-dir/secret.txt']) {
      expect((await app.request(p)).status, p).toBe(404);
    }
  });
});

describe('rule 7: no page CSP from the server', () => {
  it('sends only frame-ancestors on html', async () => {
    const r = await (await appAt('')).request('/codec');
    expect(r.headers.get('content-security-policy')).toBe("frame-ancestors 'none'");
  });
});

describe('rule 8: path handling', () => {
  const evil = [
    '/../../etc/passwd',
    '/%2e%2e/%2e%2e/etc/passwd',
    '/..%2f..%2fetc/passwd',
    '/%252e%252e/x',
    '/index.html%00.js',
    '/a\\b',
    '/a%5Cb',
    '/%E0%A4%A',
    '/a//b',
    `/${'a'.repeat(10_000)}`,
  ];
  it.each(evil)('answers 404 for %s', async (p) => {
    for (const base of ['', '/tools']) {
      const app = await appAt(base);
      const r = await app.request(`${base}${p}`);
      expect(r.status, `${base}${p.slice(0, 40)}`).toBe(404);
    }
  });

  it('cannot tell a dot-segment path from its normalised form (the URL parser resolves it before routing)', async () => {
    // The WHATWG URL parser collapses /_astro/../index.html to /index.html before any handler runs; the result is
    // an ordinary lookup in the in-memory map, so nothing outside it can be reached.
    const r = await (await appAt('')).request('/_astro/../index.html');
    expect(r.status).toBe(200);
    expect(await r.text()).toContain('<a href="/">home</a>');
  });

  it('does not alias map keys through an encoded slash or dot segment', async () => {
    const app = await appAt('');
    expect((await app.request('/_astro%2fa.js')).status).toBe(404);
    expect((await app.request('/./index.html')).status).toBeLessThan(500);
  });
});

describe('rule 10: not found', () => {
  it('serves the built 404 page to navigations and JSON to everything else', async () => {
    const app = await appAt('/tools');
    const nav = await app.request('/tools/nope', HTML);
    expect(nav.status).toBe(404);
    expect(await nav.text()).toContain('not found');
    expect(nav.headers.get('cache-control')).toBe('no-cache');
    expect(nav.headers.get('content-type')).toBe('text/html; charset=utf-8');
    const plain = await app.request('/tools/nope', { headers: { accept: '*/*' } });
    expect(plain.status).toBe(404);
    expect(plain.headers.get('content-type')).toContain('application/problem+json');
    const post = await app.request('/tools/nope', { method: 'POST', ...HTML });
    expect(post.headers.get('content-type')).toContain('application/problem+json');
  });

  it('answers HEAD navigations with the 404 status and no body', async () => {
    const r = await (await appAt('')).request('/nope', { method: 'HEAD', ...HTML });
    expect(r.status).toBe(404);
    expect(await r.text()).toBe('');
  });

  it.each([
    ['enabled', { API_ENABLED: 'true', API_AUTH: 'none', SERVER_TOOLS: 'true' }],
    ['disabled', {}],
  ])(
    'keeps JSON problems under /api/ and /internal/ with the API %s, even if the build has such files',
    async (_n, env) => {
      const app = await appAt('/tools', env);
      const paths = [
        '/tools/api/v1/nope',
        '/tools/internal/tools/nope',
        '/tools/api/x',
        '/tools/api/x.html',
        '/tools/internal/y',
        '/tools/api',
        '/tools/internal',
      ];
      for (const p of paths) {
        for (const method of ['GET', 'HEAD', 'POST']) {
          const r = await app.request(p, { method, ...HTML });
          // POST may legitimately be refused earlier by the route group's own guards (e.g. 415).
          if (method !== 'POST') expect(r.status, `${method} ${p}`).toBe(404);
          expect(r.headers.get('content-type'), `${method} ${p}`).toContain('application/problem+json');
        }
        expect(await text(app, p, HTML), p).not.toContain('static-');
      }
    },
  );

  it('falls back to JSON when the build has no 404.html', async () => {
    const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dir = await mkdtemp(join(tmpdir(), 'tooly-no404-'));
    try {
      await writeFile(join(dir, 'index.html'), 'x');
      const { app } = await buildStaticApp(dir);
      const r = await app.request('/nope', HTML);
      expect(r.status).toBe(404);
      expect(r.headers.get('content-type')).toContain('application/problem+json');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('rule 11: base path edges', () => {
  it('keeps /healthz at the root and serves index at / without a base', async () => {
    const app = await appAt('/tools');
    expect((await app.request('/healthz')).status).toBe(200);
    expect((await app.request('/tools/healthz')).status).toBe(404);
    expect((await (await appAt('')).request('/')).status).toBe(200);
  });

  it('redirects a nested base without trailing slash', async () => {
    const r = await (await appAt('/a/b')).request('/a/b');
    expect(r.status).toBe(308);
    expect(r.headers.get('location')).toBe('/a/b/');
  });
});

describe('rule 12: locale redirect', () => {
  it('redirects to /de/ only for default locale de and no cookie', async () => {
    const app = await appAt('/tools', { DEFAULT_LOCALE: 'de' });
    const r = await app.request('/tools/');
    expect(r.status).toBe(302);
    expect(r.headers.get('location')).toBe('/tools/de/');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('vary')).toContain('Cookie');
    const withCookie = await app.request('/tools/', { headers: { cookie: 'a=b; tooly_locale=en' } });
    expect(withCookie.status).toBe(200);
    expect(withCookie.headers.get('vary')).toContain('Cookie');
    expect(withCookie.headers.get('cache-control')).toBe('no-store');
    expect(await withCookie.text()).not.toContain('tooly_locale');
  });

  it('never redirects for default locale en', async () => {
    const r = await (await appAt('/tools')).request('/tools/');
    expect(r.status).toBe(200);
    // Vary: Accept-Encoding is expected (compression); the locale cookie must not vary the response.
    expect(r.headers.get('vary')).not.toContain('Cookie');
  });
});

describe('rule 13: immutable-header responses', () => {
  it('does not turn Response.redirect() into a 500', async () => {
    const app = await appAt('', {}, (base) => {
      base.get('/imm', () => Response.redirect('http://127.0.0.1/x', 302));
    });
    const r = await app.request('/imm');
    expect(r.status).toBe(302);
    expect(r.headers.get('x-request-id')).toBeTruthy();
    expect(r.headers.get('content-security-policy')).toBe("frame-ancestors 'none'");
  });
});

describe('rule 14: open redirect safety', () => {
  it.each(['//evil.example/', '/\\evil.example', '/%2Fevil.example/', '//evil.example'])('%s is 404', async (p) => {
    for (const base of ['', '/tools']) {
      const r = await (await appAt(base)).request(`${base}${p}`);
      expect(r.status, p).toBe(404);
      expect(r.headers.get('location')).toBeNull();
    }
  });
});

describe('rule 15: logging', () => {
  it('logs the pathname only', async () => {
    const { app, lines } = await buildStaticApp(fx.root);
    await app.request('/codec?secret=1');
    expect(lines.join('')).not.toContain('secret=1');
    expect(lines.join('')).toContain('"path":"/codec"');
  });
});
