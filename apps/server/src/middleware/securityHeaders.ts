import type { MiddlewareHandler } from 'hono';

// No HSTS on purpose: TLS terminates at the reverse proxy, which owns that policy. The page-level CSP ships with
// the web build (meta tag); this header only carries what a meta tag cannot, namely frame-ancestors.
const HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "frame-ancestors 'none'",
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=()',
};

export const securityHeaders: MiddlewareHandler = async (c, next) => {
  await next();
  // After next() so that error and 404 responses produced by onError/notFound are covered too.
  for (const [name, value] of Object.entries(HEADERS)) {
    if (name === 'Content-Security-Policy') {
      // A handler may set its own policy (e.g. sandboxed downloads); it must still forbid framing.
      const own = c.res.headers.get(name);
      if (own !== null) {
        if (!/(^|;)\s*frame-ancestors\s/i.test(own)) c.res.headers.set(name, `${own}; ${value}`);
        continue;
      }
    }
    c.res.headers.set(name, value);
  }
};
