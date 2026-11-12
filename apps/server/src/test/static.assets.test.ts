import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registry } from '@tooly/tools';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../config.ts';
import { BASE_PLACEHOLDER, loadAssets, MAX_FILE_BYTES, MAX_TOTAL_BYTES, publicConfig } from '../static/assets.ts';
import { createFixture, LOGO_BYTES, type Fixture } from './staticFixture.ts';

let fx: Fixture;
beforeAll(async () => {
  fx = await createFixture();
});
afterAll(async () => {
  await fx.cleanup();
});

const decode = (b: Uint8Array) => new TextDecoder().decode(b);

describe('loadAssets', () => {
  it('exports the placeholder verbatim', () => {
    expect(BASE_PLACEHOLDER).toBe('/__TOOLY_BASE__');
  });

  it('keys by path relative to the base path and substitutes the base in text files', async () => {
    const map = await loadAssets(fx.root, '/tools');
    const html = decode(map.get('/index.html')?.body ?? new Uint8Array());
    expect(html).toContain('src="/tools/_astro/a.js"');
    expect(html).toContain('href="/tools"');
    expect(html).not.toContain('__TOOLY_BASE__');
    expect(decode(map.get('/_astro/a.js')?.body ?? new Uint8Array())).toContain('/tools/_astro/b.js');
    expect(decode(map.get('/favicon.svg')?.body ?? new Uint8Array())).toContain('/tools/x');
  });

  it('turns the placeholder into "/" for an empty base path, including a bare URL attribute', async () => {
    const map = await loadAssets(fx.root, '');
    const html = decode(map.get('/index.html')?.body ?? new Uint8Array());
    expect(html).toContain('src="/_astro/a.js"');
    expect(html).toContain('href="/"');
    expect(html).not.toContain('__TOOLY_BASE__');
  });

  it('never rewrites binary files', async () => {
    const map = await loadAssets(fx.root, '/tools');
    expect(Buffer.from(map.get('/_astro/logo.png')?.body ?? new Uint8Array()).equals(LOGO_BYTES)).toBe(true);
    expect(map.get('/_astro/logo.png')?.contentType).toBe('image/png');
  });

  it('sets content types with charset for text and octet-stream for unknown extensions', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tooly-ct-'));
    try {
      await writeFile(join(dir, 'index.html'), 'x');
      await writeFile(join(dir, 'a.mjs'), 'x');
      await writeFile(join(dir, 'a.css'), 'x');
      await writeFile(join(dir, 'a.json'), '{}');
      await writeFile(join(dir, 'a.zzzunknown'), 'x');
      const map = await loadAssets(dir, '');
      expect(map.get('/index.html')?.contentType).toBe('text/html; charset=utf-8');
      expect(map.get('/a.mjs')?.contentType).toBe('text/javascript; charset=utf-8');
      expect(map.get('/a.css')?.contentType).toBe('text/css; charset=utf-8');
      expect(map.get('/a.json')?.contentType).toBe('application/json; charset=utf-8');
      expect(map.get('/a.zzzunknown')?.contentType).toBe('application/octet-stream');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('computes a strong etag over the final bytes and flags only /_astro/ as immutable', async () => {
    const a = await loadAssets(fx.root, '/a');
    const b = await loadAssets(fx.root, '/bb');
    expect(a.get('/index.html')?.etag).toMatch(/^"[0-9a-f]{32}"$/);
    expect(a.get('/index.html')?.etag).not.toBe(b.get('/index.html')?.etag);
    expect(a.get('/_astro/logo.png')?.etag).toBe(b.get('/_astro/logo.png')?.etag);
    expect(a.get('/_astro/a.js')?.immutable).toBe(true);
    expect(a.get('/index.html')?.immutable).toBe(false);
    expect(a.get('/favicon.svg')?.immutable).toBe(false);
  });

  it('skips dotfiles and symbolic links', async () => {
    const map = await loadAssets(fx.root, '');
    expect(map.has('/.secret')).toBe(false);
    expect(map.has('/linked.txt')).toBe(false);
    expect([...map.keys()].some((k) => k.startsWith('/linked-dir'))).toBe(false);
    expect([...map.keys()].every((k) => k.startsWith('/'))).toBe(true);
    expect(map.has('/de/index.html')).toBe(true);
  });

  it('refuses a missing web root and a root without index.html', async () => {
    await expect(loadAssets(join(fx.root, 'nope'), '')).rejects.toThrow(/does not exist/);
    const dir = await mkdtemp(join(tmpdir(), 'tooly-empty-'));
    try {
      await expect(loadAssets(dir, '')).rejects.toThrow(/index\.html/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('exports the default caps as exactly 200 MiB and 50 MiB', () => {
    expect(MAX_TOTAL_BYTES).toBe(200 * 1024 * 1024);
    expect(MAX_FILE_BYTES).toBe(50 * 1024 * 1024);
  });

  it('refuses a single file over the per-file cap', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tooly-big-'));
    try {
      await writeFile(join(dir, 'index.html'), 'x');
      await writeFile(join(dir, 'big.bin'), Buffer.alloc(2049));
      await expect(loadAssets(dir, '', { maxTotalBytes: 100_000, maxFileBytes: 2048 })).rejects.toThrow(
        /per-file limit/,
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('refuses a build over the total cap', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tooly-total-'));
    try {
      await writeFile(join(dir, 'index.html'), 'x');
      await mkdir(join(dir, 'd'));
      for (let i = 0; i < 5; i++) await writeFile(join(dir, 'd', `f${String(i)}.bin`), Buffer.alloc(1000));
      await expect(loadAssets(dir, '', { maxTotalBytes: 4000, maxFileBytes: 2048 })).rejects.toThrow(/total limit/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('ignores everything under the reserved top-level api/ and internal/ and reports the count', async () => {
    let ignored = -1;
    const map = await loadAssets(fx.root, '', {
      onReservedIgnored: (n) => {
        ignored = n;
      },
    });
    expect([...map.keys()].filter((k) => k.startsWith('/api/') || k.startsWith('/internal/'))).toEqual([]);
    expect(ignored).toBe(2);
  });
});

describe('publicConfig', () => {
  const names = registry.tools.map((t) => t.slug);

  it('has exactly the six public keys and no secrets', () => {
    const hash = 'a'.repeat(64);
    const config = loadConfig(
      {
        API_ENABLED: 'true',
        API_TOKENS: hash,
        ALLOWED_HOSTS: 'example.com',
        DNS_SERVERS: '8.8.8.8',
        TRUST_PROXY: '1',
        BASE_PATH: '/tools',
        DEFAULT_LOCALE: 'de',
        CUSTOM_LINKS: '[{"label":"Docs","url":"https://example.com"}]',
      },
      names,
    );
    const out = publicConfig(config);
    expect(Object.keys(out).sort()).toEqual(
      ['apiEnabled', 'basePath', 'customLinks', 'defaultLocale', 'serverTools', 'toolsDisabled'].sort(),
    );
    expect(out).toEqual({
      basePath: '/tools',
      serverTools: false,
      apiEnabled: true,
      toolsDisabled: [],
      customLinks: [{ label: 'Docs', url: 'https://example.com' }],
      defaultLocale: 'de',
    });
    expect(JSON.stringify(out)).not.toContain(hash);
  });
});
