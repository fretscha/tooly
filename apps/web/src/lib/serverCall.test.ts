import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_RESPONSE_BYTES, serverCall } from './serverCall.ts';

function problem(status: number, body: Record<string, unknown>, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ status, ...body }), {
    status,
    headers: { 'content-type': 'application/problem+json', ...headers },
  });
}

function mockFetch(response: Response | (() => Promise<Response>)) {
  return vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(typeof response === 'function' ? response : () => Promise.resolve(response));
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('serverCall request', () => {
  it('POSTs JSON same-origin to the internal endpoint under the base path', async () => {
    const spy = mockFetch(new Response('{"ok":1}', { headers: { 'content-type': 'application/json' } }));
    await serverCall('dns-lookup', 'lookup', { name: 'example.com' });
    expect(spy).toHaveBeenCalledOnce();
    const [url, init] = spy.mock.calls[0] ?? [];
    expect(url).toBe('/internal/tools/dns-lookup/lookup');
    expect(init).toMatchObject({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"name":"example.com"}',
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
    });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([
    ['../admin', 'lookup'],
    ['dns-lookup', 'lookup?x=1'],
    ['DNS', 'lookup'],
    ['dns-lookup', ''],
  ])('refuses slugs that are not kebab-case (%s/%s) without calling fetch', async (tool, mode) => {
    const spy = mockFetch(new Response('{}'));
    expect(await serverCall(tool, mode, {})).toMatchObject({ ok: false, code: 'invalid-request' });
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('serverCall outcome mapping', () => {
  it('2xx JSON → ok with the output', async () => {
    mockFetch(new Response('{"name":"example.com","results":[]}', { headers: { 'content-type': 'application/json' } }));
    expect(await serverCall('dns-lookup', 'lookup', {})).toEqual({
      ok: true,
      output: { name: 'example.com', results: [] },
    });
  });

  it('validation problem → invalid-input with the first field error', async () => {
    mockFetch(
      problem(400, {
        type: 'urn:tooly:problem:validation',
        title: 'Invalid input',
        detail: 'The input is invalid.',
        errors: [
          { field: 'name', message: 'Invalid length' },
          { field: 'types', message: 'other' },
        ],
      }),
    );
    expect(await serverCall('dns-lookup', 'lookup', {})).toEqual({
      ok: false,
      code: 'invalid-input',
      message: 'Invalid length',
      field: 'name',
    });
  });

  it('validation problem copies rule and expected into the failure, ignoring an unknown rule', async () => {
    const send = async (entry: Record<string, unknown>) => {
      mockFetch(problem(400, { type: 'urn:tooly:problem:validation', title: 't', detail: 'd', errors: [entry] }));
      return serverCall('dns-lookup', 'lookup', {});
    };
    expect(await send({ field: 'n', message: 'expected value <=8', rule: 'value', expected: '<=8' })).toEqual({
      ok: false,
      code: 'invalid-input',
      message: 'expected value <=8',
      field: 'n',
      rule: 'value',
      expected: '<=8',
    });
    expect(await send({ field: 'n', message: 'm', rule: 'bogus' })).not.toHaveProperty('rule');
  });

  it('tool-error problem → the tool code, its detail and field', async () => {
    mockFetch(
      problem(422, {
        type: 'urn:tooly:problem:tool-error',
        title: 'Tool error',
        detail: 'Not a valid hostname.',
        code: 'invalid-name',
        field: 'name',
      }),
    );
    expect(await serverCall('dns-lookup', 'lookup', {})).toEqual({
      ok: false,
      code: 'invalid-name',
      message: 'Not a valid hostname.',
      field: 'name',
    });
  });

  it.each([
    [404, 'disabled', 'disabled'],
    [503, 'timeout', 'timeout'],
    [503, 'busy', 'busy'],
    [403, 'forbidden', 'forbidden'],
    [404, 'not-found', 'server-error'],
    [413, 'payload-too-large', 'server-error'],
    [500, 'internal', 'server-error'],
  ])('%i %s problem → %s', async (status, type, code) => {
    mockFetch(problem(status, { type: `urn:tooly:problem:${type}`, title: 't', detail: 'server text' }));
    const result = await serverCall('dns-lookup', 'lookup', {});
    expect(result).toMatchObject({ ok: false, code });
    // Only tool errors and validation messages come from the server; everything else is a fixed text.
    expect(JSON.stringify(result)).not.toContain('server text');
  });

  it('429 → rate-limited with the Retry-After seconds', async () => {
    mockFetch(
      problem(429, { type: 'urn:tooly:problem:rate-limited', title: 't', detail: 'slow down' }, { 'retry-after': '5' }),
    );
    expect(await serverCall('dns-lookup', 'lookup', {})).toMatchObject({
      ok: false,
      code: 'rate-limited',
      retryAfter: 5,
    });
  });

  it('a non-problem error response → server-error', async () => {
    mockFetch(new Response('<html>bad gateway</html>', { status: 502, headers: { 'content-type': 'text/html' } }));
    expect(await serverCall('dns-lookup', 'lookup', {})).toMatchObject({ ok: false, code: 'server-error' });
  });

  it('a 2xx answer that is not JSON → server-error', async () => {
    mockFetch(new Response('<html></html>', { headers: { 'content-type': 'text/html' } }));
    expect(await serverCall('dns-lookup', 'lookup', {})).toMatchObject({ ok: false, code: 'server-error' });
  });

  it('network failure → network', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockFetch(() => Promise.reject(new TypeError('Failed to fetch')));
    expect(await serverCall('dns-lookup', 'lookup', {})).toMatchObject({ ok: false, code: 'network' });
  });

  it('refuses a response body over 2 MB', async () => {
    const big = `{"x":"${'a'.repeat(MAX_RESPONSE_BYTES)}"}`;
    mockFetch(new Response(big, { headers: { 'content-type': 'application/json' } }));
    expect(await serverCall('dns-lookup', 'lookup', {})).toMatchObject({ ok: false, code: 'server-error' });
  });

  it('times out after 15 s → timeout', async () => {
    vi.useFakeTimers();
    // fetch never settles on its own; the abort signal must end the call.
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'));
          });
        }),
    );
    const pending = serverCall('dns-lookup', 'lookup', {});
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await pending).toMatchObject({ ok: false, code: 'timeout' });
  });

  it('a newer call aborts the older one → superseded', async () => {
    let calls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => {
      calls += 1;
      if (calls === 1)
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'));
          });
        });
      return Promise.resolve(new Response('{"n":2}', { headers: { 'content-type': 'application/json' } }));
    });
    const first = serverCall('dns-lookup', 'lookup', { n: 1 });
    const second = serverCall('dns-lookup', 'lookup', { n: 2 });
    expect(await first).toMatchObject({ ok: false, code: 'superseded' });
    expect(await second).toEqual({ ok: true, output: { n: 2 } });
  });
});
