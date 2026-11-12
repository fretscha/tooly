import type { Context, MiddlewareHandler } from 'hono';
import { RateLimiterMemory, type RateLimiterRes } from 'rate-limiter-flexible';
import { problem } from '../problem.ts';

const WINDOW_SECONDS = 60;

export function retryAfterSeconds(result: RateLimiterRes): string {
  return String(Math.max(1, Math.ceil(result.msBeforeNext / 1000)));
}

/** The limiter is created per call, so every createApp (and every test) owns its own counters. */
export function rateLimit(options: { perMinute: number; key(c: Context): string }): MiddlewareHandler {
  const limiter = new RateLimiterMemory({ points: options.perMinute, duration: WINDOW_SECONDS });
  return async (c, next) => {
    try {
      const result = await limiter.consume(options.key(c));
      c.header('RateLimit-Limit', String(options.perMinute));
      c.header('RateLimit-Remaining', String(result.remainingPoints));
    } catch (rejection) {
      // rate-limiter-flexible rejects with a RateLimiterRes when the quota is spent; anything else is a real error.
      if (rejection instanceof Error) throw rejection;
      c.header('Retry-After', retryAfterSeconds(rejection as RateLimiterRes));
      return problem(c, 429, 'rate-limited', 'Too many requests; slow down.');
    }
    await next();
  };
}
