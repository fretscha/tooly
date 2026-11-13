import { createHash, timingSafeEqual } from 'node:crypto';
import type { MiddlewareHandler } from 'hono';
import { RateLimiterMemory, type RateLimiterRes } from 'rate-limiter-flexible';
import { problem } from '../problem.ts';
import { retryAfterSeconds } from './rateLimit.ts';

// RFC 7235: the scheme is case-insensitive; one SP; the token is visible ASCII only.
const BEARER = /^bearer ([\x21-\x7e]{1,512})$/i;
const FAILURES_PER_MINUTE = 10;
const CALLER_ID_LENGTH = 16;

function unauthorized(c: Parameters<MiddlewareHandler>[0]): Response {
  c.header('WWW-Authenticate', 'Bearer realm="tooly"');
  // One text for a missing, malformed and wrong token: the response must not tell an attacker which part was off.
  return problem(c, 401, 'unauthorized', 'Authentication is required.');
}

/**
 * Bearer-token check against SHA-256 digests. Failures from one client key are counted separately and, past the
 * limit, blocked even when the token is correct, so guessing cannot be done at the pace of the general rate limit.
 */
export function tokenAuth(hashes: string[]): MiddlewareHandler {
  const failures = new RateLimiterMemory({ points: FAILURES_PER_MINUTE, duration: 60 });
  const configured = hashes.map((hash) => Buffer.from(hash, 'hex'));

  return async (c, next) => {
    const key = (c.get('clientKey') as string | undefined) ?? 'unknown';
    const tooMany = (state: RateLimiterRes) => {
      c.header('Retry-After', retryAfterSeconds(state));
      return problem(c, 429, 'rate-limited', 'Too many failed authentication attempts; slow down.');
    };

    // The check is synchronous and comes first, so no other request can run between it and the counting below.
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
      // The answer follows from the atomic consume itself, so concurrent bad requests cannot all slip past a
      // check-then-count gap: exactly FAILURES_PER_MINUTE of them get 401, the rest 429.
      try {
        await failures.consume(key);
      } catch (rejection) {
        if (rejection instanceof Error) throw rejection;
        return tooMany(rejection as RateLimiterRes);
      }
      return unauthorized(c);
    }

    // A correct token is refused too while the client is locked out; otherwise guessing could continue at the pace
    // of the general rate limit. It only reads the count. Taking a point and handing it back on success (the earlier
    // design) let concurrent valid requests started in the same tick hold every point between their consume and
    // reward, and the 11th valid request was refused.
    const state = await failures.get(key);
    if (state !== null && state.consumedPoints >= FAILURES_PER_MINUTE) return tooMany(state);
    // Opaque and derived from the hash, so the caller id is safe to use as a limiter key and in logs.
    c.set('callerId', (hashes[matched] ?? '').slice(0, CALLER_ID_LENGTH));
    await next();
    return undefined;
  };
}
