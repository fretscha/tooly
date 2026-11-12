import type { Context } from 'hono';

/**
 * Runs `mutate` on the response headers. A Response built by Response.redirect() or fetch() has immutable headers and
 * setting one throws, which would turn a valid redirect into a 500; such a response is re-wrapped first.
 */
export function mutateHeaders(c: Context, mutate: (headers: Headers) => void): void {
  try {
    mutate(c.res.headers);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    c.res = new Response(c.res.body, c.res);
    mutate(c.res.headers);
  }
}
