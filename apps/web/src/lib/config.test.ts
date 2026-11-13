import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BASE,
  DEFAULT_CONFIG,
  createConfigLoader,
  joinBase,
  normaliseBase,
  parsePublicConfig,
  safeCustomLinks,
  url,
} from './config.ts';

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('base path helpers', () => {
  it('strips trailing slashes so an empty base becomes ""', () => {
    expect(normaliseBase('/')).toBe('');
    expect(normaliseBase('/tools/')).toBe('/tools');
    expect(normaliseBase('/tools')).toBe('/tools');
    expect(normaliseBase('/__TOOLY_BASE__')).toBe('/__TOOLY_BASE__');
  });

  it('joins base and path without doubling slashes', () => {
    expect(joinBase('', '/codec')).toBe('/codec');
    expect(joinBase('/tools', '/codec')).toBe('/tools/codec');
    expect(joinBase('/tools', '/')).toBe('/tools/');
    expect(() => joinBase('/tools', 'codec')).toThrow(/must start with "\/"/);
  });

  it('exposes BASE from the build and url() built on it', () => {
    // Vitest runs with BASE_URL "/", so the base is empty.
    expect(BASE).toBe('');
    expect(url('/config.json')).toBe('/config.json');
  });
});

describe('parsePublicConfig', () => {
  // defaultLocale is sent by the server but only the server acts on it (root redirect), so the client drops it too.
  it('accepts a complete config and ignores unknown keys, defaultLocale among them', () => {
    const parsed = parsePublicConfig({
      basePath: '/tools',
      serverTools: true,
      apiEnabled: true,
      toolsDisabled: ['jwt'],
      customLinks: [{ label: 'Wiki', url: 'https://wiki.example.com/' }],
      defaultLocale: 'de',
      surprise: 1,
    });
    expect(parsed).toEqual({
      basePath: '/tools',
      serverTools: true,
      apiEnabled: true,
      toolsDisabled: ['jwt'],
      customLinks: [{ label: 'Wiki', url: 'https://wiki.example.com/' }],
    });
  });

  it('replaces wrongly shaped fields with defaults field by field', () => {
    const parsed = parsePublicConfig({
      serverTools: 'yes',
      toolsDisabled: 'jwt',
      defaultLocale: 'fr',
      apiEnabled: true,
    });
    expect(parsed).toEqual({ ...DEFAULT_CONFIG, apiEnabled: true });
  });

  it('returns defaults for non-objects', () => {
    expect(parsePublicConfig(null)).toEqual(DEFAULT_CONFIG);
    expect(parsePublicConfig([1, 2])).toEqual(DEFAULT_CONFIG);
    expect(parsePublicConfig('x')).toEqual(DEFAULT_CONFIG);
  });

  it('drops custom links that are not http(s) URLs', () => {
    const parsed = parsePublicConfig({
      customLinks: [
        { label: 'ok', url: 'https://example.com/' },
        { label: 'js', url: 'javascript:alert(1)' },
        { label: 'data', url: 'data:text/html,<b>x</b>' },
        { label: 'relative', url: '/x' },
        { label: 42, url: 'https://example.com/' },
        { label: 'plain', url: 'http://intranet.local/' },
      ],
    });
    expect(parsed.customLinks).toEqual([
      { label: 'ok', url: 'https://example.com/' },
      { label: 'plain', url: 'http://intranet.local/' },
    ]);
  });
});

describe('safeCustomLinks', () => {
  it('keeps only http: and https: links with non-empty labels', () => {
    expect(
      safeCustomLinks([
        { label: '', url: 'https://a.example/' },
        { label: 'b', url: ' JAVASCRIPT:alert(1)' },
        { label: 'c', url: 'https://user:pw@c.example/' },
        { label: 'd', url: 'https://d.example/' },
      ]),
    ).toEqual([{ label: 'd', url: 'https://d.example/' }]);
  });
});

describe('createConfigLoader', () => {
  it('fetches config.json once with no-store and same-origin', async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify({ serverTools: true }), { status: 200 })),
    );
    const load = createConfigLoader(fetchMock);
    const [a, b] = await Promise.all([load(), load()]);
    expect(a.serverTools).toBe(true);
    expect(b).toBe(a);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/config.json', {
      cache: 'no-store',
      credentials: 'same-origin',
      mode: 'same-origin',
      redirect: 'error',
    });
  });

  it('resolves to defaults when the fetch rejects', async () => {
    const load = createConfigLoader(() => Promise.reject(new TypeError('network down')));
    await expect(load()).resolves.toEqual(DEFAULT_CONFIG);
    expect(console.warn).toHaveBeenCalled();
  });

  it('resolves to defaults on an HTTP error or invalid JSON', async () => {
    await expect(createConfigLoader(() => Promise.resolve(new Response('nope', { status: 500 })))()).resolves.toEqual(
      DEFAULT_CONFIG,
    );
    await expect(createConfigLoader(() => Promise.resolve(new Response('{oops', { status: 200 })))()).resolves.toEqual(
      DEFAULT_CONFIG,
    );
  });

  it('resolves to defaults when fetch throws synchronously', async () => {
    const load = createConfigLoader(() => {
      throw new Error('blocked');
    });
    await expect(load()).resolves.toEqual(DEFAULT_CONFIG);
  });
});
