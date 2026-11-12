import type { MiddlewareHandler } from 'hono';
import { problem } from '../problem.ts';
import { effectiveHost } from './forwarded.ts';

/**
 * Refuses requests addressed to a host this server is not configured to serve. A DNS-rebinding page reaches an
 * intranet instance under the attacker's own name, so without this its requests look same-origin to the origin check.
 * Entries are matched exactly (host or host:port, as configured); an empty list means "not enforced".
 */
export function allowedHosts(hosts: string[], trustProxy: number): MiddlewareHandler {
  const allowed = new Set(hosts);
  return async (c, next) => {
    if (allowed.size > 0 && !allowed.has(effectiveHost(c, trustProxy))) {
      return problem(c, 421, 'forbidden', 'This host is not served here.');
    }
    await next();
    return undefined;
  };
}
