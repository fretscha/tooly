import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

export type ProblemCode =
  | 'validation'
  | 'tool-error'
  | 'unauthorized'
  | 'forbidden'
  | 'rate-limited'
  | 'payload-too-large'
  | 'timeout'
  | 'busy'
  | 'not-found'
  | 'method-not-allowed'
  | 'disabled'
  | 'unsupported-media-type'
  | 'internal';

const TITLES: Record<ProblemCode, string> = {
  validation: 'Invalid input',
  'tool-error': 'Tool error',
  unauthorized: 'Unauthorized',
  forbidden: 'Forbidden',
  'rate-limited': 'Too many requests',
  'payload-too-large': 'Payload too large',
  timeout: 'Timeout',
  busy: 'Server busy',
  'not-found': 'Not found',
  'method-not-allowed': 'Method not allowed',
  disabled: 'Disabled',
  'unsupported-media-type': 'Unsupported media type',
  internal: 'Internal error',
};

export function problem(
  c: Context,
  status: number,
  code: ProblemCode,
  detail: string,
  extra: Record<string, unknown> = {},
): Response {
  // Spread extra first so it can never override the standard members.
  const body = { ...extra, type: `urn:tooly:problem:${code}`, title: TITLES[code], status, detail };
  return c.newResponse(JSON.stringify(body), status as ContentfulStatusCode, {
    'content-type': 'application/problem+json',
  });
}
