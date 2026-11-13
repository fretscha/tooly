import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';
import type { Context } from 'hono';
import type { Logger } from '../logger.ts';

export type Encoding = 'br' | 'gzip';

export const MIN_COMPRESS_BYTES = 1024;
const SUPPORTED: readonly Encoding[] = ['br', 'gzip']; // order is the tie-break: br wins at equal q

const brotliAsync = promisify(brotliCompress);
const gzipAsync = promisify(gzip);

type Codec = (body: Uint8Array) => Promise<Uint8Array>;

const DEFAULT_CODECS: Record<Encoding, Codec> = {
  br: (body) => brotliAsync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }),
  gzip: (body) => gzipAsync(body, { level: 9 }),
};

export interface CompressorOptions {
  logger?: Logger;
  /** Replaces the zlib calls; tests use it to count how often a body is compressed. */
  codecs?: Partial<Record<Encoding, Codec>>;
}

export interface Compressor {
  /** The coding a response would use, decided from the request and the file alone (nothing is compressed yet). */
  select(contentType: string, size: number, acceptEncoding: string | undefined): Encoding | undefined;
  encode(
    key: string,
    body: Uint8Array,
    contentType: string,
    acceptEncoding: string | undefined,
  ): Promise<{ body: Uint8Array; encoding?: Encoding }>;
}

/** Text-like formats shrink well; images, fonts and archives are already compressed. */
export function isCompressibleType(contentType: string): boolean {
  const type = (contentType.split(';')[0] ?? '').trim().toLowerCase();
  return (
    type.startsWith('text/') ||
    type === 'application/javascript' ||
    type === 'application/json' ||
    type === 'application/xml' ||
    type === 'image/svg+xml' ||
    type.endsWith('+json') ||
    type.endsWith('+xml')
  );
}

const QVALUE = /^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/;

/** Returns the preferred supported coding, or undefined for identity. A malformed header means identity. */
export function negotiateEncoding(header: string | undefined): Encoding | undefined {
  if (header === undefined || header.trim() === '') return undefined;
  const weights = new Map<string, number>();
  for (const part of header.split(',')) {
    const [rawCoding = '', ...params] = part.split(';');
    const coding = rawCoding.trim().toLowerCase();
    if (coding === '' || !/^[a-z0-9!#$%&'*+.^_`|~-]+$/.test(coding)) return undefined;
    let q = 1;
    for (const param of params) {
      const match = /^\s*q\s*=\s*(\S+)\s*$/i.exec(param);
      if (match === null) {
        if (param.trim() === '') return undefined;
        continue;
      }
      if (!QVALUE.test(match[1] ?? '')) return undefined;
      q = Number(match[1]);
    }
    weights.set(coding, q);
  }
  let best: Encoding | undefined;
  let bestQ = 0;
  for (const coding of SUPPORTED) {
    const q = weights.get(coding) ?? weights.get('*') ?? 0;
    if (q > bestQ) {
      best = coding;
      bestQ = q;
    }
  }
  return best;
}

/**
 * Compresses at most once per `key` and coding. Keys must come from a fixed set (the static files loaded at startup),
 * never from request input, because the cache is never evicted.
 */
export function createCompressor(options: CompressorOptions = {}): Compressor {
  const codecs = { ...DEFAULT_CODECS, ...options.codecs };
  const cache = new Map<string, Promise<Uint8Array | undefined>>();

  const select: Compressor['select'] = (contentType, size, acceptEncoding) =>
    size >= MIN_COMPRESS_BYTES && isCompressibleType(contentType) ? negotiateEncoding(acceptEncoding) : undefined;

  const compress = (key: string, body: Uint8Array, encoding: Encoding): Promise<Uint8Array | undefined> => {
    const cacheKey = `${encoding}:${key}`;
    let pending = cache.get(cacheKey);
    if (pending === undefined) {
      pending = codecs[encoding](body).then(
        // Incompressible content is not worth the Vary-dependent variant.
        (out) => (out.byteLength < body.byteLength ? out : undefined),
        (error: unknown) => {
          // A transient zlib failure must not stick until restart; only "no gain" results stay cached.
          cache.delete(cacheKey);
          // Never the body: it can be large and is not needed to diagnose a zlib failure.
          options.logger?.error(
            { file: key, encoding, err: error instanceof Error ? { name: error.name, message: error.message } : {} },
            'compression failed, serving the identity body',
          );
          return undefined;
        },
      );
      cache.set(cacheKey, pending);
    }
    return pending;
  };

  return {
    select,
    async encode(key, body, contentType, acceptEncoding) {
      const encoding = select(contentType, body.byteLength, acceptEncoding);
      if (encoding === undefined) return { body };
      const out = await compress(key, body, encoding);
      return out === undefined ? { body } : { body: out, encoding };
    },
  };
}

/** A compressed variant is a different representation, so it needs its own validator. */
export function variantEtag(etag: string, encoding: Encoding | undefined): string {
  return encoding === undefined ? etag : `${etag.slice(0, -1)}-${encoding}"`;
}

/** True when an If-None-Match header lists the tag (weak comparison, as RFC 9110 requires for GET). */
export function matchesEtag(header: string | undefined, etag: string): boolean {
  if (header === undefined) return false;
  return header.split(',').some((candidate) => {
    const value = candidate.trim();
    return value === '*' || value.replace(/^W\//, '') === etag;
  });
}

export interface NegotiatedResource {
  /** Fixed per resource (the static map key), never derived from the request: it keys the compression cache. */
  key: string;
  body: Uint8Array;
  contentType: string;
  /** The identity validator; each coding derives its own. */
  etag: string;
  headers: Record<string, string>;
}

/**
 * The one place that turns a resource into a 200/304/HEAD response. The validator is planned from the request alone
 * (so a 304 never compresses anything), then recomputed from what was actually served, because compression can fall
 * back to identity.
 */
export async function negotiatedResponse(
  c: Context,
  compressor: Compressor,
  resource: NegotiatedResource,
): Promise<Response> {
  const acceptEncoding = c.req.header('accept-encoding');
  c.header('Vary', 'Accept-Encoding', { append: true });
  const planned = compressor.select(resource.contentType, resource.body.byteLength, acceptEncoding);
  const plannedEtag = variantEtag(resource.etag, planned);
  if (matchesEtag(c.req.header('if-none-match'), plannedEtag)) {
    return c.body(null, 304, { ...resource.headers, ETag: plannedEtag });
  }
  const { body, encoding } = await compressor.encode(resource.key, resource.body, resource.contentType, acceptEncoding);
  const headers: Record<string, string> = {
    ...resource.headers,
    ETag: variantEtag(resource.etag, encoding),
    'Content-Length': String(body.byteLength),
    'Content-Type': resource.contentType,
  };
  if (encoding !== undefined) headers['Content-Encoding'] = encoding;
  if (c.req.method === 'HEAD') return c.body(null, 200, headers);
  return c.body(body as Uint8Array<ArrayBuffer>, 200, headers);
}
