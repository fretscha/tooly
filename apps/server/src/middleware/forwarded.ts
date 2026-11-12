import type { Context } from 'hono';

const HOST = /^[A-Za-z0-9.:[\]-]{1,255}$/;

// Proxies overwrite X-Forwarded-Proto and X-Forwarded-Host rather than append to them, so the right-most value is
// the one the nearest trusted proxy wrote; anything to its left could have been supplied by the client.
function rightMost(c: Context, name: string): string | undefined {
  const value = c.req.header(name)?.split(',').pop()?.trim();
  return value === undefined || value === '' ? undefined : value;
}

/** The host the client addressed, lower-cased; forwarded headers count only when a proxy we operate sets them. */
export function effectiveHost(c: Context, trustProxy: number): string {
  if (trustProxy > 0) {
    const forwarded = rightMost(c, 'x-forwarded-host');
    if (forwarded !== undefined && HOST.test(forwarded)) return forwarded.toLowerCase();
  }
  return (c.req.header('host') ?? new URL(c.req.url).host).toLowerCase();
}

export function effectiveProto(c: Context, trustProxy: number): string {
  if (trustProxy > 0) {
    const forwarded = rightMost(c, 'x-forwarded-proto')?.toLowerCase();
    if (forwarded === 'http' || forwarded === 'https') return forwarded;
  }
  return new URL(c.req.url).protocol.slice(0, -1);
}
