import type { Registry } from '@tooly/tools';
import type { Context, Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import type { AppEnv } from '../app.ts';
import type { Config } from '../config.ts';
import { problem } from '../problem.ts';
import { PREFIXED_LOCALES, aliasLocation } from './aliases.ts';
import { publicConfig, type Asset } from './assets.ts';

export interface StaticDeps {
  config: Config;
  registry: Registry;
  assets: Map<string, Asset>;
}

const LOCALE_COOKIE = 'tooly_locale';
const IMMUTABLE = 'public, max-age=31536000, immutable';
const REVALIDATE = 'no-cache';

/** Decoded once; null means the path must be answered with 404 (it could otherwise alias a map key). */
function safePath(rest: string): string | null {
  // An encoded slash would make /_astro%2fa.js alias the key /_astro/a.js.
  if (/%2f/i.test(rest)) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(rest);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\') || decoded.includes('//')) return null;
  if (decoded.split('/').includes('..')) return null;
  return decoded;
}

function matchesEtag(header: string | undefined, etag: string): boolean {
  if (header === undefined) return false;
  return header.split(',').some((candidate) => {
    const value = candidate.trim();
    return value === '*' || value.replace(/^W\//, '') === etag;
  });
}

function lookup(assets: Map<string, Asset>, path: string): Asset | undefined {
  const exact = assets.get(path);
  if (exact) return exact;
  if (path.endsWith('/')) return assets.get(`${path}index.html`);
  const last = path.slice(path.lastIndexOf('/') + 1);
  // Astro's build.format "file" emits /codec.html for the page /codec.
  if (!last.includes('.')) return assets.get(`${path}.html`);
  return undefined;
}

/**
 * Registers the web app routes on the base-path sub-app. Called after the API groups so those win, and it
 * installs the catch-all itself because the 404 page depends on the loaded build.
 */
export function mountStatic(base: Hono<AppEnv>, d: StaticDeps): void {
  const { config, registry, assets } = d;
  const publicJson = JSON.stringify(publicConfig(config));
  const localeRedirects = config.defaultLocale === 'de';

  const notFoundProblem = (c: Context<AppEnv>) => problem(c, 404, 'not-found', 'No such resource.');
  const notFoundPage = (c: Context<AppEnv>, page: Asset) =>
    c.body(page.body as Uint8Array<ArrayBuffer>, 404, {
      'Content-Type': page.contentType,
      'Cache-Control': REVALIDATE,
    });
  const notFound = (c: Context<AppEnv>) => {
    const navigation =
      (c.req.method === 'GET' || c.req.method === 'HEAD') && (c.req.header('accept') ?? '').includes('text/html');
    const page = navigation ? assets.get('/404.html') : undefined;
    return page ? notFoundPage(c, page) : notFoundProblem(c);
  };

  base.on(['GET', 'HEAD'], '/config.json', (c) => {
    return c.body(publicJson, 200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  });

  base.all('*', (c) => {
    // The raw pathname, not c.req.path: Hono already decodes part of it and a second decode would unescape %25xx.
    const pathname = new URL(c.req.url).pathname;
    if (config.basePath !== '' && pathname === config.basePath) return c.redirect(`${config.basePath}/`, 308);
    const rest = pathname.slice(config.basePath.length);
    // Reserved for the API groups for every method: unknown paths there are JSON problems, never a build file or page.
    if (/^\/(api|internal)(\/|$)/.test(rest)) return notFoundProblem(c);
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD') return notFoundProblem(c);

    const path = safePath(rest);
    if (path === null) return notFound(c);

    const segments = path
      .slice(1)
      .replace(/\.html$/, '')
      .split('/');
    const [first = '', second] = segments;
    const locale = PREFIXED_LOCALES.find((l) => l === first);
    const aliasSlug =
      segments.length === 1 ? first : segments.length === 2 && locale !== undefined ? second : undefined;
    if (aliasSlug) {
      const location = aliasLocation(registry, config.basePath, aliasSlug, segments.length === 2 ? locale : undefined);
      if (location !== undefined) return c.redirect(location, 308);
    }

    const localeSensitive = localeRedirects && path === '/';
    if (localeSensitive) {
      c.header('Vary', 'Cookie');
      if (getCookie(c, LOCALE_COOKIE) === undefined) {
        c.header('Cache-Control', 'no-store');
        return c.redirect(`${config.basePath}/de/`, 302);
      }
    }

    const asset = lookup(assets, path);
    if (!asset) {
      // The target comes from the matched map key plus the configured base, never from the raw request path.
      const last = path.slice(path.lastIndexOf('/') + 1);
      if (!last.includes('.') && !path.endsWith('/') && assets.has(`${path}/index.html`)) {
        return c.redirect(`${config.basePath}${path}/`, 308);
      }
      return notFound(c);
    }
    if (asset === assets.get('/404.html')) return notFoundPage(c, asset);

    const headers: Record<string, string> = {
      ETag: asset.etag,
      'Cache-Control': localeSensitive ? 'no-store' : asset.immutable ? IMMUTABLE : REVALIDATE,
    };
    if (matchesEtag(c.req.header('if-none-match'), asset.etag)) return c.body(null, 304, headers);
    return c.body(asset.body as Uint8Array<ArrayBuffer>, 200, { ...headers, 'Content-Type': asset.contentType });
  });
}
