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
    // A handler may have set a stricter policy for its own response (e.g. sandboxed file downloads).
    if (name === 'Content-Security-Policy' && c.res.headers.has(name)) continue;
    c.res.headers.set(name, value);
  }
};
