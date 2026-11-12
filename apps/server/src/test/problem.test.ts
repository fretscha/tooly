import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { problem, type ProblemCode } from '../problem.ts';

function appWith(code: ProblemCode, extra?: Record<string, unknown>) {
  return new Hono().get('/', (c) => problem(c, 418, code, 'the detail', extra));
}

describe('problem', () => {
  it('renders an RFC 9457 style body', async () => {
    const res = await appWith('validation', { field: 'input' }).request('/');
    expect(res.status).toBe(418);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(await res.json()).toEqual({
      type: 'urn:tooly:problem:validation',
      title: 'Invalid input',
      status: 418,
      detail: 'the detail',
      field: 'input',
    });
  });

  it('has fixed titles', async () => {
    const titles: Record<ProblemCode, string> = {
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
    for (const [code, title] of Object.entries(titles)) {
      const body = (await (await appWith(code as ProblemCode).request('/')).json()) as { title: string };
      expect(body.title).toBe(title);
    }
  });

  it('does not let extra override reserved members', async () => {
    const res = await appWith('not-found', { type: 'x', title: 'x', status: 1, detail: 'x', keep: 1 }).request('/');
    expect(await res.json()).toEqual({
      type: 'urn:tooly:problem:not-found',
      title: 'Not found',
      status: 418,
      detail: 'the detail',
      keep: 1,
    });
  });
});
