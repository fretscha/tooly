import type { Context, MiddlewareHandler } from 'hono';
import { problem } from '../problem.ts';

const HOST = /^[A-Za-z0-9.:[\]-]{1,255}$/;

function forwardedValue(c: Context, name: string, trustProxy: number): string | undefined {
  const entries = (c.req.header(name) ?? '').split(',').map((entry) => entry.trim());
  return entries.length >= trustProxy ? entries[entries.length - trustProxy] : undefined;
}

/** The origin the browser used to reach us; forwarded headers count only when a proxy we operate sets them. */
function ownOrigin(c: Context, trustProxy: number): string | undefined {
  const url = new URL(c.req.url);
  let proto = url.protocol.slice(0, -1);
  let host = c.req.header('host') ?? url.host;
  if (trustProxy > 0) {
    const forwardedProto = forwardedValue(c, 'x-forwarded-proto', trustProxy)?.toLowerCase();
    const forwardedHost = forwardedValue(c, 'x-forwarded-host', trustProxy);
    if (forwardedProto === 'http' || forwardedProto === 'https') proto = forwardedProto;
    if (forwardedHost !== undefined && HOST.test(forwardedHost)) host = forwardedHost;
  }
  try {
    return new URL(`${proto}://${host}`).origin;
  } catch {
    return undefined;
  }
}

function sameOriginAsRequest(c: Context, origin: string, trustProxy: number): boolean {
  let presented: string;
  try {
    presented = new URL(origin).origin;
  } catch {
    // "null" and other opaque origins never match.
    return false;
  }
  return presented === ownOrigin(c, trustProxy);
}

/**
 * CSRF defence for the token-less internal route. A cross-site page can make a browser send a request with ambient
 * credentials, so a browser-sent request must prove it came from this origin. Non-browser clients send neither header
 * and are allowed: they have no ambient credentials to abuse.
 */
export function sameOrigin(trustProxy: number): MiddlewareHandler {
  return async (c, next) => {
    const site = c.req.header('sec-fetch-site');
    const origin = c.req.header('origin');
    if (
      (site !== undefined && site !== 'same-origin') ||
      (origin !== undefined && !sameOriginAsRequest(c, origin, trustProxy))
    ) {
      return problem(c, 403, 'forbidden', 'Cross-origin requests are not allowed.');
    }
    await next();
    return undefined;
  };
}

/**
 * Only application/json: a cross-site HTML form can send nothing else without a CORS preflight, which this server
 * never approves, so requiring it closes the form-post route even for browsers without Fetch Metadata.
 */
export const requireJson: MiddlewareHandler = async (c, next) => {
  const type = (c.req.header('content-type') ?? '').split(';')[0]?.trim().toLowerCase();
  if (type !== 'application/json') {
    return problem(c, 415, 'unsupported-media-type', 'The request content type is not supported.');
  }
  await next();
  return undefined;
};
