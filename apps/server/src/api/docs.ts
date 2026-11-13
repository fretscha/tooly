import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Context, Hono, MiddlewareHandler } from 'hono';
import type { AppEnv } from '../app.ts';
import { SERVER_PACKAGE_DIR } from '../paths.ts';
import type { Logger } from '../logger.ts';
import { problem } from '../problem.ts';
import { createCompressor, variantEtag } from '../static/compress.ts';
import type { OpenApiDocument } from './openapi.ts';

/**
 * Scalar renders the page into the DOM and injects one <style> element at runtime, hence 'unsafe-inline' for styles
 * only. Scripts are limited to this origin and there is no eval, so a compromised document cannot run code.
 */
export const DOCS_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const BUNDLE_CACHE_CONTROL = 'public, max-age=3600';

// Everything in Scalar that would contact a third party is switched off here, because the CSP alone is not the
// policy: a request that CSP blocks would still show up as a console error and as a broken feature.
const SCALAR_CONFIGURATION = {
  // Anonymous usage statistics sent to Scalar.
  telemetry: false,
  // Fonts would be loaded from fonts.scalar.com; the system font stack is used instead.
  withDefaultFonts: false,
  // "Try it" requests would otherwise be relayed through proxy.scalar.com. Empty means: call this server directly.
  proxyUrl: '',
  // Scalar's hosted AI agent and MCP generator talk to Scalar's cloud.
  agent: { disabled: true },
  mcp: { disabled: true },
  // Links to Scalar's dashboard and registry.
  showDeveloperTools: 'never',
  hideClientButton: true,
  // A bearer token typed into "try it" must not be written to localStorage.
  persistAuth: false,
} as const;

function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
}

/**
 * Relative URLs resolve against /api/docs, so the page works under any base path without knowing it. There is no
 * inline script or style: the options travel in a data attribute that Scalar reads from the element.
 */
export function docsPageHtml(): string {
  const configuration = escapeAttribute(JSON.stringify(SCALAR_CONFIGURATION));
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Tooly API</title>
    <link rel="icon" href="data:," />
  </head>
  <body>
    <script id="api-reference" type="application/json" data-url="v1/openapi.json" data-configuration="${configuration}"></script>
    <script src="docs/scalar.js"></script>
  </body>
</html>
`;
}

const VENDOR_DIR = join(SERVER_PACKAGE_DIR, 'vendor', 'scalar');

// Set by tsdown (`define`) from vendor/scalar/VENDORED.json when the server is bundled; undefined when running from
// source, where the file next to the bundle is the only record.
declare const __SCALAR_SHA256__: string | undefined;
const PINNED_SCALAR_SHA256 = typeof __SCALAR_SHA256__ === 'string' ? __SCALAR_SHA256__ : undefined;

/**
 * The standalone browser build is one self-contained file, committed under vendor/scalar so that the server does not
 * install Scalar's whole dependency tree. In the bundled server its expected SHA-256 is compiled into dist/, so it
 * does not sit beside the file it protects: this catches a file that was corrupted, truncated or swapped in the image
 * afterwards. It does not defend against an attacker who can rewrite dist/main.js itself, or against a malicious
 * bundle that was vendored in the first place (that is what `pnpm vendor:scalar` verifies).
 */
export function loadScalarBundle(directory: string = VENDOR_DIR, expectedSha256?: string): Buffer {
  const bundle = readFileSync(join(directory, 'standalone.js'));
  const expected =
    expectedSha256 ??
    PINNED_SCALAR_SHA256 ??
    (JSON.parse(readFileSync(join(directory, 'VENDORED.json'), 'utf8')) as { sha256: string }).sha256;
  const actual = createHash('sha256').update(bundle).digest('hex');
  if (actual !== expected) {
    throw new Error(`Vendored standalone.js has SHA-256 ${actual}, which does not match VENDORED.json (${expected}).`);
  }
  return bundle;
}

/** The version shown in the served document; the snapshot is written from the same package.json. */
export function serverVersion(): string {
  // The image ships package.json next to dist/ anyway: its "type": "module" is what makes dist/*.js load as ESM.
  const manifest = JSON.parse(readFileSync(join(SERVER_PACKAGE_DIR, 'package.json'), 'utf8')) as { version: string };
  return manifest.version;
}

/** True when an If-None-Match header lists the tag (weak comparison, as RFC 9110 requires for GET). */
function matchesEtag(header: string | undefined, etag: string): boolean {
  if (header === undefined) return false;
  if (header.trim() === '*') return true;
  return header.split(',').some((candidate) => candidate.trim().replace(/^W\//, '') === etag);
}

export interface DocsOptions {
  /** Runs before every docs route: client identification and the IP flood limiter. */
  guard: MiddlewareHandler<AppEnv>;
  logger?: Logger;
  document: OpenApiDocument & { servers: Array<{ url: string }> };
}

/**
 * Registered before the token middleware of /api/v1/*, so these GET routes need no token. Each carries the flood
 * guard itself. A POST to the same paths does not match here and still meets auth, then a 404.
 */
export function mountDocs(base: Hono<AppEnv>, options: DocsOptions): void {
  const { guard } = options;
  const documentJson = JSON.stringify(options.document);
  const page = docsPageHtml();
  const bundle = loadScalarBundle();
  const etag = `"${createHash('sha256').update(bundle).digest('base64url')}"`;
  // Only the bundle is compressed here; the OpenAPI document and the API stay uncompressed on purpose (BREACH).
  const compressor = createCompressor(options.logger ? { logger: options.logger } : {});
  const BUNDLE_TYPE = 'text/javascript; charset=utf-8';

  const notAllowed = (c: Context<AppEnv>) => {
    c.header('Allow', 'GET, HEAD');
    return problem(c, 405, 'method-not-allowed', 'Use GET.');
  };

  base.get('/api/v1/openapi.json', guard, (c) =>
    c.body(documentJson, 200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' }),
  );

  base.get('/api/docs', guard, (c) =>
    c.body(page, 200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Content-Security-Policy': DOCS_CSP,
    }),
  );
  // Relative on purpose: the base path is not known here, and "../docs" from /<base>/api/docs/ is the page.
  base.get('/api/docs/', guard, (c) => {
    c.header('Location', '../docs');
    return c.body(null, 308);
  });
  base.get('/api/docs/scalar.js', guard, async (c) => {
    const acceptEncoding = c.req.header('accept-encoding');
    c.header('Vary', 'Accept-Encoding');
    const planned = compressor.select(BUNDLE_TYPE, bundle.byteLength, acceptEncoding);
    const headers: Record<string, string> = {
      ETag: variantEtag(etag, planned),
      'Cache-Control': BUNDLE_CACHE_CONTROL,
      'Content-Security-Policy': DOCS_CSP,
    };
    if (matchesEtag(c.req.header('if-none-match'), headers.ETag as string)) return c.body(null, 304, headers);
    const { body, encoding } = await compressor.encode('/api/docs/scalar.js', bundle, BUNDLE_TYPE, acceptEncoding);
    headers.ETag = variantEtag(etag, encoding);
    headers['Content-Length'] = String(body.byteLength);
    if (encoding !== undefined) headers['Content-Encoding'] = encoding;
    headers['Content-Type'] = BUNDLE_TYPE;
    if (c.req.method === 'HEAD') return c.body(null, 200, headers);
    return c.body(body as Uint8Array<ArrayBuffer>, 200, headers);
  });
  base.all('/api/docs', guard, notAllowed);
  base.all('/api/docs/', guard, notAllowed);
  base.all('/api/docs/scalar.js', guard, notAllowed);
}
