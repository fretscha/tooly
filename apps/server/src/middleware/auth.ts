import { createHash, timingSafeEqual } from 'node:crypto';
import type { MiddlewareHandler } from 'hono';
import { RateLimiterMemory } from 'rate-limiter-flexible';
import { problem } from '../problem.ts';
import { retryAfterSeconds } from './rateLimit.ts';

// RFC 7235: the scheme is case-insensitive; one SP; the token is visible ASCII only.
const BEARER = /^bearer ([\x21-\x7e]{1,512})$/i;
const FAILURES_PER_MINUTE = 10;
const CALLER_ID_LENGTH = 16;

export interface TokenAuthOptions {
  maxFailuresPerMinute?: number;
}

function unauthorized(c: Parameters<MiddlewareHandler>[0]): Response {
  c.header('WWW-Authenticate', 'Bearer realm="tooly"');
  // One text for a missing, malformed and wrong token: the response must not tell an attacker which part was off.
  return problem(c, 401, 'unauthorized', 'Authentication is required.');
}

/**
 * Bearer-token check against SHA-256 digests. Failures from one client key are counted separately and, past the
 * limit, blocked even when the token is correct, so guessing cannot be done at the pace of the general rate limit.
 */
export function tokenAuth(hashes: string[], options: TokenAuthOptions = {}): MiddlewareHandler {
  const maxFailures = options.maxFailuresPerMinute ?? FAILURES_PER_MINUTE;
  const failures = new RateLimiterMemory({ points: maxFailures, duration: 60 });
  const configured = hashes.map((hash) => Buffer.from(hash, 'hex'));

  return async (c, next) => {
    const key = (c.get('clientKey') as string | undefined) ?? 'unknown';
    const spent = await failures.get(key);
    if (spent && spent.consumedPoints >= maxFailures) {
      c.header('Retry-After', retryAfterSeconds(spent));
      return problem(c, 429, 'rate-limited', 'Too many failed authentication attempts; slow down.');
    }

    const presented = BEARER.exec(c.req.header('authorization') ?? '')?.[1];
    let matched = -1;
    if (presented !== undefined) {
      const digest = createHash('sha256').update(presented).digest();
      // No early exit: the work done must not depend on which hash (if any) matched.
      configured.forEach((hash, index) => {
        const equal = hash.length === digest.length && timingSafeEqual(hash, digest);
        if (equal && matched === -1) matched = index;
      });
    }

    if (matched === -1) {
      try {
        await failures.consume(key);
      } catch {
        // Quota already spent by a concurrent failure: the request is refused either way.
      }
      return unauthorized(c);
    }
    // Opaque and derived from the hash, so the caller id is safe to use as a limiter key and in logs.
    c.set('callerId', (hashes[matched] ?? '').slice(0, CALLER_ID_LENGTH));
    await next();
    return undefined;
  };
}
