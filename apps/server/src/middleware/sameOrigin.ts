import type { Context, MiddlewareHandler } from 'hono';
import { problem } from '../problem.ts';
import { effectiveHost, effectiveProto } from './forwarded.ts';

/** The origin the browser used to reach us. */
function ownOrigin(c: Context, trustProxy: number): string | undefined {
  try {
    return new URL(`${effectiveProto(c, trustProxy)}://${effectiveHost(c, trustProxy)}`).origin;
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
  // Other methods fall through to the route's own 405 answer instead of a misleading 415.
  if (c.req.method !== 'POST') return next();
  const type = (c.req.header('content-type') ?? '').split(';')[0]?.trim().toLowerCase();
  if (type !== 'application/json') {
    return problem(c, 415, 'unsupported-media-type', 'The request content type is not supported.');
  }
  await next();
  return undefined;
};
