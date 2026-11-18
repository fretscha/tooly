import { createRegistry, defineMode, defineTool, registry as realRegistry } from '@tooly/tools';
import * as v from 'valibot';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.ts';
import { loadConfig } from '../config.ts';
import { createLogger } from '../logger.ts';
import { createWorkerPool, type WorkerPool } from '../worker/pool.ts';
import { FIXTURE_REGISTRY_MODULE } from './fixtures/module.ts';
import { buildApp } from './helpers.ts';

let pool: WorkerPool;
beforeAll(() => {
  pool = createWorkerPool({ registryModule: FIXTURE_REGISTRY_MODULE, maxThreads: 2 });
});
afterAll(async () => {
  await pool.close();
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
type Problem = { type: string; status: number; detail: string; code?: string; field?: string; errors?: unknown[] };

describe('tool API', () => {
  it('serves JSON modes and maps validation and tool errors', async () => {
    const { post } = buildApp(pool);
    expect(await (await post('/api/v1/codec/encode', { codec: 'base64', text: 'hi' })).json()).toEqual({
      text: 'aGk=',
    });
    const bad = await post('/api/v1/codec/encode', { codec: 'rot13', text: 'hi' });
    expect(bad.status).toBe(400);
    expect(bad.headers.get('content-type')).toContain('application/problem+json');
    const body = (await bad.json()) as Problem;
    expect(body.type).toBe('urn:tooly:problem:validation');
    expect((body.errors?.[0] as { field: string }).field).toBe('codec');
    expect(body.errors?.[0]).toMatchObject({ rule: 'one-of' });
    expect((await post('/api/v1/codec/decode', { codec: 'base64', text: 'a$b' })).status).toBe(422);
    expect((await post('/api/v1/nope/x', {})).status).toBe(404);
  });

  it('answers 405 with an Allow header for other methods', async () => {
    const { app } = buildApp(pool);
    for (const method of ['GET', 'PUT', 'DELETE']) {
      const res = await app.request('/api/v1/codec/encode', { method });
      expect(res.status, method).toBe(405);
      expect(res.headers.get('allow')).toBe('POST');
      expect(((await res.json()) as Problem).type).toBe('urn:tooly:problem:method-not-allowed');
    }
  });

  it('answers 404 for modes with api: false and for unknown modes', async () => {
    const { post } = buildApp(pool);
    expect((await post('/api/v1/fixture/hidden', {})).status).toBe(404);
    expect((await post('/api/v1/stopwatch/run', {})).status).toBe(404);
    expect((await post('/api/v1/codec/nope', {})).status).toBe(404);
    expect((await post('/api/v1/__proto__/constructor', {})).status).toBe(404);
  });

  it('mounts under the base path', async () => {
    const { post } = buildApp(pool, { BASE_PATH: '/tools' });
    expect((await post('/tools/api/v1/codec/encode', { codec: 'base64', text: 'hi' })).status).toBe(200);
    expect((await post('/api/v1/codec/encode', { codec: 'base64', text: 'hi' })).status).toBe(404);
  });

  describe('content types', () => {
    it('requires application/json for JSON modes, ignoring case and parameters', async () => {
      const { app, post } = buildApp(pool);
      const wrong = await app.request('/api/v1/codec/encode', {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: 'x',
      });
      expect(wrong.status).toBe(415);
      expect(((await wrong.json()) as Problem).type).toBe('urn:tooly:problem:unsupported-media-type');
      const missing = await app.request('/api/v1/codec/encode', { method: 'POST', body: '{}' });
      expect(missing.status).toBe(415);
      const ok = await post(
        '/api/v1/codec/encode',
        { codec: 'base64', text: 'hi' },
        { 'content-type': 'Application/JSON; charset=utf-8' },
      );
      expect(ok.status).toBe(200);
    });

    it('treats an empty JSON body as {} and rejects malformed or non-object bodies with a root error', async () => {
      const { app } = buildApp(pool);
      const send = (body: string) =>
        app.request('/api/v1/fixture/echo', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
      const empty = await send('');
      expect(empty.status).toBe(200);
      expect(await empty.json()).toEqual({});
      for (const body of ['[1]', '"s"', 'null', '{oops']) {
        const res = await send(body);
        expect(res.status, body).toBe(400);
        const problem = (await res.json()) as Problem;
        expect(problem.type).toBe('urn:tooly:problem:validation');
        expect((problem.errors?.[0] as { field: string }).field).toBe('');
      }
    });

    it('truncates validation messages so a large value is not reflected back', async () => {
      const { post } = buildApp(pool);
      const res = await post('/api/v1/codec/encode', { codec: 'x'.repeat(100_000), text: 'a' });
      const text = await res.text();
      expect(res.status).toBe(400);
      expect(text.length).toBeLessThan(2000);
    });
  });

  describe('binary input', () => {
    const encode = (query: string, init: RequestInit) =>
      buildApp(pool).app.request(`/api/v1/file-base64/encode${query}`, { method: 'POST', ...init });

    it('reads an octet-stream body into the binary field and the rest from the query string', async () => {
      const res = await encode('?dataUri=false', {
        headers: { 'content-type': 'application/octet-stream' },
        body: PNG,
      });
      expect(await res.json()).toEqual({ text: 'iVBORw==' });
      const withUri = await encode('?dataUri=true&mime=image/png&bogus=1', {
        headers: { 'content-type': 'application/octet-stream' },
        body: PNG,
      });
      expect(await withUri.json()).toEqual({ text: 'data:image/png;base64,iVBORw==' });
    });

    it('reports a bad query value by field and never echoes unknown keys', async () => {
      const res = await encode('?dataUri=maybe&SENTINEL-KEY=1', {
        headers: { 'content-type': 'application/octet-stream' },
        body: PNG,
      });
      const text = await res.text();
      expect(res.status).toBe(400);
      expect((JSON.parse(text) as Problem).errors).toEqual([expect.objectContaining({ field: 'dataUri' })]);
      expect(text).not.toContain('SENTINEL-KEY');
    });

    it('ignores a query-string value for the binary field itself', async () => {
      const res = await encode('?data=ignored', { headers: { 'content-type': 'application/octet-stream' }, body: PNG });
      expect(await res.json()).toEqual({ text: 'iVBORw==' });
    });

    it('accepts multipart with exactly one file part and string fields', async () => {
      const form = new FormData();
      form.set('data', new File([PNG], 'x.png'));
      form.set('dataUri', 'true');
      form.set('mime', 'image/png');
      const res = await encode('', { body: form });
      expect(await res.json()).toEqual({ text: 'data:image/png;base64,iVBORw==' });
    });

    it('rejects multipart with a missing or duplicated file part', async () => {
      const none = new FormData();
      none.set('dataUri', 'true');
      const missing = await encode('', { body: none });
      expect(missing.status).toBe(400);
      expect(((await missing.json()) as Problem).errors).toEqual([expect.objectContaining({ field: 'data' })]);
      const twice = new FormData();
      twice.append('data', new File([PNG], 'a.png'));
      twice.append('data', new File([PNG], 'b.png'));
      const dup = await encode('', { body: twice });
      expect(dup.status).toBe(400);
      expect(((await dup.json()) as Problem).errors).toEqual([expect.objectContaining({ field: 'data' })]);
      const asText = new FormData();
      asText.set('data', 'not a file');
      expect((await encode('', { body: asText })).status).toBe(400);
    });

    it('answers 400 validation for a malformed multipart body', async () => {
      const bodies = [
        '--nope\r\nContent-Disposition: form-data; name="data"; filename="a"\r\n\r\nabc',
        'garbage without any boundary',
        '',
      ];
      for (const body of bodies) {
        const res = await encode('', { headers: { 'content-type': 'multipart/form-data; boundary=xyz' }, body });
        expect(res.status, body).toBe(400);
        expect(((await res.json()) as Problem).type).toBe('urn:tooly:problem:validation');
      }
      const noBoundary = await encode('', { headers: { 'content-type': 'multipart/form-data' }, body: 'x' });
      expect(noBoundary.status).toBe(400);
    });

    it('accepts JSON with a standard Base64 string and rejects invalid Base64', async () => {
      const json = (body: unknown) =>
        encode('', { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      expect(await (await json({ data: 'iVBORw==' })).json()).toEqual({ text: 'iVBORw==' });
      for (const data of ['not base64!', 'iVBORw=', 'iVB-Rw==']) {
        const res = await json({ data });
        expect(res.status, data).toBe(400);
        expect(((await res.json()) as Problem).errors).toEqual([expect.objectContaining({ field: 'data' })]);
      }
    });

    it('answers 415 for other content types', async () => {
      expect((await encode('', { headers: { 'content-type': 'text/plain' }, body: 'x' })).status).toBe(415);
    });
  });

  describe('output', () => {
    it('sends binary results as an attachment that can never render', async () => {
      const { post } = buildApp(pool);
      const dec = await post('/api/v1/file-base64/decode', { text: 'data:image/png;base64,iVBORw==' });
      expect(dec.status).toBe(200);
      expect(dec.headers.get('content-type')).toBe('image/png');
      expect(new Uint8Array(await dec.arrayBuffer())).toEqual(PNG);
      expect(dec.headers.get('x-content-type-options')).toBe('nosniff');
      expect(dec.headers.get('content-disposition')).toBe('attachment; filename="download"');
      expect(dec.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox; frame-ancestors 'none'");
      expect(dec.headers.get('cache-control')).toBe('no-cache');
    });

    it.each([
      ['IMAGE/PNG', 'IMAGE/PNG'],
      ['text/plain;charset=utf-8', 'text/plain;charset=utf-8'],
      ['text/plain; charset=utf-8', 'application/octet-stream'],
      ['text/html, <script>', 'application/octet-stream'],
      ['nonsense', 'application/octet-stream'],
      ['text/' + 'a'.repeat(260), 'application/octet-stream'],
    ])('uses mime %j as %j', async (mime, expected) => {
      const { post } = buildApp(pool);
      const res = await post('/api/v1/fixture/mime-out', { mime });
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe(expected);
    });

    it('never caches secret results, binary or JSON; everything else is no-cache', async () => {
      const { post } = buildApp(pool);
      expect((await post('/api/v1/fixture/secret-gen', {})).headers.get('cache-control')).toBe('no-store');
      const file = await post('/api/v1/fixture/secret-file', {});
      expect(file.headers.get('cache-control')).toBe('no-store');
      expect(file.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox; frame-ancestors 'none'");
      expect((await post('/api/v1/fixture/echo', {})).headers.get('cache-control')).toBe('no-cache');
      expect((await post('/api/v1/fixture/echo', [])).headers.get('cache-control')).toBe('no-cache');
      expect((await post('/api/v1/nope/x', {})).headers.get('cache-control')).toBe('no-cache');
      expect((await post('/api/v1/fixture/boom', {})).headers.get('cache-control')).toBe('no-cache');
    });

    it('keeps the shell frame-ancestors policy on JSON responses', async () => {
      const { post } = buildApp(pool);
      expect((await post('/api/v1/fixture/echo', {})).headers.get('content-security-policy')).toBe(
        "frame-ancestors 'none'",
      );
    });

    it('serialises bytes as Base64 and bigint as a decimal string in JSON', async () => {
      const { post } = buildApp(pool);
      const res = await post('/api/v1/fixture/typed-out', {});
      expect(await res.json()).toEqual({ data: 'AQID', big: '123' });
    });
  });

  describe('errors', () => {
    it('maps a ToolError to 422 with code and field, without its cause', async () => {
      const { post } = buildApp(pool);
      const res = await post('/api/v1/fixture/tool-fail', {});
      const text = await res.text();
      expect(res.status).toBe(422);
      expect(JSON.parse(text)).toMatchObject({
        type: 'urn:tooly:problem:tool-error',
        detail: 'SENTINEL-TOOLERR-MSG',
        code: 'bad-thing',
        field: 'thing',
      });
      expect(text).not.toContain('SENTINEL-CAUSE');
    });

    it('hides internal errors and output-schema mismatches but logs them', async () => {
      const { post, lines } = buildApp(pool);
      const boom = await post('/api/v1/fixture/boom', {});
      const text = await boom.text();
      expect(boom.status).toBe(500);
      expect(JSON.parse(text)).toMatchObject({ type: 'urn:tooly:problem:internal' });
      expect(text).not.toContain('SENTINEL');
      const bad = await post('/api/v1/fixture/bad-output', {});
      expect(bad.status).toBe(500);
      expect(await bad.text()).not.toContain('not a number');
      expect(lines.join('')).toContain('SENTINEL-INTERNAL');
    });

    it('logs only paths and expectations for an output-schema mismatch, never the received value', async () => {
      const { post, lines } = buildApp(pool);
      await post('/api/v1/fixture/bad-output', {});
      const logged = lines.join('');
      expect(logged).not.toContain('not a number');
      expect(logged).not.toContain('Invalid type');
      expect(logged).toContain('\\"path\\":\\"n\\"');
      expect(logged).toContain('\\"expected\\":\\"number\\"');
    });

    it.each(['secret-boom', 'secret-boom-inline'])(
      'logs no error message for a failing secret mode (%s)',
      async (mode) => {
        const { post, lines } = buildApp(pool);
        const res = await post(`/api/v1/fixture/${mode}`, {});
        expect(res.status).toBe(500);
        const logged = lines.join('');
        expect(logged).not.toContain('SENTINEL-SECRET-MSG');
        expect(logged).toContain('"name":"Error"');
      },
    );

    it('logs a truncated message and the stack frames of a failing worker call', async () => {
      const { post, lines } = buildApp(pool);
      await post('/api/v1/fixture/boom', {});
      const logged = lines.join('');
      expect(logged).toContain('SENTINEL-INTERNAL');
      expect(logged).toContain('registry.ts');
      expect(logged).not.toContain('SENTINEL-CAUSE');
    });

    it('truncates a failing worker call to 200 characters of message and genuine frames only', async () => {
      const { post, lines } = buildApp(pool);
      await post('/api/v1/fixture/boom-long', {});
      const logged = lines.join('');
      expect(logged).toContain('L'.repeat(200));
      expect(logged).not.toContain('L'.repeat(201));
      expect(logged).not.toContain('evil.js');
      expect(logged).toContain('registry.ts');
    });

    it('logs at most 20 output-schema issues', async () => {
      const { post, lines } = buildApp(pool);
      await post('/api/v1/fixture/bad-output-many', {});
      const logged = lines.join('');
      expect(logged).not.toContain('SENTINEL-BAD');
      const failure = lines.map((l) => JSON.parse(l) as { err?: { message: string } }).find((e) => e.err);
      const issues = JSON.parse(failure?.err?.message.split('schema: ')[1] ?? '[]') as unknown[];
      expect(issues).toHaveLength(20);
    });

    it('truncates a long ToolError message in the problem detail', async () => {
      const { post } = buildApp(pool);
      const res = await post('/api/v1/fixture/long-message', {});
      const problem = (await res.json()) as Problem;
      expect(res.status).toBe(422);
      expect(problem.detail.length).toBeLessThanOrEqual(300);
    });

    it('does not quote the offending input when binary decoding fails', async () => {
      const { post } = buildApp(pool);
      const res = await post('/api/v1/codec/decode', { codec: 'binary', text: '0'.repeat(999_000) });
      const text = await res.text();
      expect(res.status).toBe(422);
      expect(text.length).toBeLessThan(1000);
    });

    it('refuses to start when a server-side mode is also heavy', () => {
      const tool = defineTool({
        slug: 'bad',
        name: 'Bad',
        description: 'x',
        category: 'validate',
        keywords: [],
        aliases: [],
        modes: [
          defineMode({
            id: 'm',
            title: 'm',
            input: v.object({}),
            output: v.object({}),
            example: {},
            runsOn: 'server',
            heavy: true,
            run: () => ({}),
          }),
        ],
      });
      const registry = createRegistry([tool]);
      expect(() =>
        createApp({
          config: loadConfig({}, ['bad']),
          registry,
          deps: { now: () => new Date(), randomBytes: () => new Uint8Array() },
          pool,
          logger: createLogger({ level: 'silent' }),
        }),
      ).toThrow(/bad\/m.*heavy/);
    });
  });

  describe('validation reporting', () => {
    // valibot's own messages end in 'but received "<value>"'; on a secret mode that value can be key material.
    it('never echoes a received value, also on the secret jwt/sign mode, and keeps field paths', async () => {
      const { post } = buildApp(pool);
      const marker = 'MARKER-7f3a-SECRET';
      const res = await post('/api/v1/jwt/sign', { payload: `${marker}-as-string`, key: { k: marker }, alg: marker });
      expect(res.status).toBe(400);
      const text = await res.text();
      expect(text).not.toContain(marker);
      const problem = JSON.parse(text) as Problem;
      const errors = problem.errors as Array<{ field: string; message: string }>;
      expect(errors.map((e) => e.field).sort()).toEqual(['alg', 'key', 'payload']);
      expect(errors.find((e) => e.field === 'payload')?.message).toBe('expected an object');
    });

    it('caps the number of reported issues at 20 and uses dotted paths', async () => {
      const { post } = buildApp(pool);
      const res = await post('/api/v1/fixture/many', { items: Array.from({ length: 50 }, () => 'x') });
      const problem = (await res.json()) as Problem;
      expect(res.status).toBe(400);
      expect(problem.errors).toHaveLength(20);
      expect((problem.errors?.[3] as { field: string }).field).toBe('items.3');
    });

    it('answers 415 for application/json-patch+json', async () => {
      const { post } = buildApp(pool);
      const res = await post('/api/v1/fixture/echo', {}, { 'content-type': 'application/json-patch+json' });
      expect(res.status).toBe(415);
    });

    it('sends no-store on an error response from a secret mode', async () => {
      const { post } = buildApp(pool);
      const res = await post('/api/v1/fixture/secret-boom-inline', {});
      expect(res.status).toBe(500);
      expect(res.headers.get('cache-control')).toBe('no-store');
    });

    it('keeps the attachment and sandbox headers when the mime falls back', async () => {
      const { post } = buildApp(pool);
      const res = await post('/api/v1/fixture/mime-out', { mime: 'text/html, <script>' });
      expect(res.headers.get('content-type')).toBe('application/octet-stream');
      expect(res.headers.get('content-disposition')).toBe('attachment; filename="download"');
      expect(res.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox; frame-ancestors 'none'");
    });
  });

  describe('limits', () => {
    it('sheds load with 503 busy once the pool queue is full, and recovers', async () => {
      const small = createWorkerPool({ registryModule: FIXTURE_REGISTRY_MODULE, maxThreads: 1 });
      try {
        const { post, entries } = buildApp(small, { CALL_TIMEOUT_MS: '1500' });
        const started = performance.now();
        const timed = Array.from({ length: 4 }, () =>
          Promise.resolve(post('/api/v1/fixture/spin', {})).then(async (res) => ({
            res,
            elapsed: performance.now() - started,
            type: ((await res.json()) as Problem).type,
          })),
        );
        const results = await Promise.all(timed);
        const busy = results.filter((r) => r.type === 'urn:tooly:problem:busy');
        const timedOut = results.filter((r) => r.type === 'urn:tooly:problem:timeout');
        expect(busy).toHaveLength(1);
        expect(timedOut).toHaveLength(3);
        expect(busy[0]?.res.status).toBe(503);
        expect(busy[0]?.res.headers.get('retry-after')).toBe('2');
        expect(busy[0]?.elapsed).toBeLessThan(1000);
        expect(timedOut[0]?.res.headers.get('retry-after')).toBe('5');
        expect(entries().filter((e) => e['outcome'] === 'busy')).toHaveLength(1);
        expect((await post('/api/v1/fixture/echo-heavy', { n: 1 })).status).toBe(200);
      } finally {
        await small.close();
      }
    }, 15_000);

    it('answers 503 with Retry-After when a heavy call outlasts the timeout', async () => {
      const { post } = buildApp(pool, { CALL_TIMEOUT_MS: '300' });
      const spinning = post('/api/v1/fixture/spin', {});
      expect((await post('/api/v1/fixture/echo', { a: 1 })).status).toBe(200);
      const res = await spinning;
      expect(res.status).toBe(503);
      expect(res.headers.get('retry-after')).toBe('5');
      expect(((await res.json()) as Problem).type).toBe('urn:tooly:problem:timeout');
    });

    // The runaway pattern of the regex tests: backtracking that no machine finishes (a quadratic YAML key check used
    // here until duplicate keys were found in linear time).
    it('cuts off a runaway regular expression and keeps serving', async () => {
      const { post } = buildApp(pool, { CALL_TIMEOUT_MS: '500' });
      const slow = post('/api/v1/regex/test', { pattern: '(a+)+$', flags: [], text: `${'a'.repeat(40)}!` });
      expect((await post('/api/v1/fixture/echo', { a: 1 })).status).toBe(200);
      expect((await slow).status).toBe(503);
    }, 20_000);

    it('returns 422 output-too-large for an inline mode', async () => {
      const { post } = buildApp(pool, { MAX_OUTPUT_BYTES: '1024' });
      const res = await post('/api/v1/fixture/fill', { n: 2000 });
      expect(res.status).toBe(422);
      expect(await res.json()).toMatchObject({ type: 'urn:tooly:problem:tool-error', code: 'output-too-large' });
      expect((await post('/api/v1/fixture/fill', { n: 1000 })).status).toBe(200);
    });

    it('returns 422 output-too-large for a worker result, refused inside the worker', async () => {
      const { post } = buildApp(pool, { MAX_OUTPUT_BYTES: '65536' });
      const text = '{"a":'.repeat(254) + '1' + '}'.repeat(254);
      const res = await post('/api/v1/format/convert', { from: 'json', to: 'yaml', text, indent: 8 });
      expect(res.status).toBe(422);
      expect(await res.json()).toMatchObject({ type: 'urn:tooly:problem:tool-error', code: 'output-too-large' });
    });

    // Under 1 MB of input that would indent into roughly 1 GB of YAML: the core estimate must refuse it before the
    // worker writes anything, which the core's own message (not the worker's post-hoc cap message) shows.
    it('refuses indentation amplification in the worker before the output is built', async () => {
      const { post } = buildApp(pool, { CALL_TIMEOUT_MS: '30000' });
      const text = `${'['.repeat(254)}${Array.from({ length: 245_000 }, () => '1').join(',')}${']'.repeat(254)}`;
      const res = await post('/api/v1/format/convert', { from: 'json', to: 'yaml', text, indent: 8 });
      expect(res.status).toBe(422);
      const body = (await res.json()) as Problem;
      expect(body).toMatchObject({ type: 'urn:tooly:problem:tool-error', code: 'output-too-large' });
      expect(body.detail).toMatch(/would be up to \d+ characters/);
      expect((await post('/api/v1/format/convert', { from: 'json', to: 'yaml', text: '{"a":1}' })).status).toBe(200);
    }, 40_000);

    it('turns a worker crash into a 500 for that request only', async () => {
      const { post } = buildApp(pool, { CALL_TIMEOUT_MS: '30000' });
      const crashed = await post('/api/v1/fixture/oom', {});
      expect(crashed.status).toBe(500);
      expect(((await crashed.json()) as Problem).type).toBe('urn:tooly:problem:internal');
      expect((await post('/api/v1/fixture/echo', { a: 1 })).status).toBe(200);
      expect((await post('/api/v1/format/convert', { from: 'json', to: 'yaml', text: '{"a":1}' })).status).toBe(200);
    }, 40_000);
  });

  describe('logging', () => {
    it('writes one call line per request with outcome, never any payload', async () => {
      const { post, entries, lines } = buildApp(pool);
      const res = await post('/api/v1/codec/encode', { codec: 'base64', text: 'SENTINEL-PAYLOAD' });
      await post('/api/v1/fixture/tool-fail', { SENTINEL: 'SENTINEL-PAYLOAD' });
      await post('/api/v1/codec/encode', { codec: 'SENTINEL-PAYLOAD', text: 'a' });
      expect(lines.join('')).not.toContain('SENTINEL-PAYLOAD');
      expect(lines.join('')).not.toContain('SENTINEL-TOOLERR-MSG');
      expect(lines.join('')).toContain('"tool":"codec"');
      const calls = entries().filter((e) => e['msg'] === 'tool call');
      expect(calls).toHaveLength(3);
      expect(calls[0]).toMatchObject({
        tool: 'codec',
        mode: 'encode',
        outcome: 'ok',
        heavy: true,
        requestId: res.headers.get('x-request-id'),
      });
      expect(typeof calls[0]?.['durationMs']).toBe('number');
      expect(calls[1]).toMatchObject({ tool: 'fixture', mode: 'tool-fail', outcome: 'tool-error' });
      expect(calls[2]).toMatchObject({ outcome: 'validation' });
    });

    it('records timeout and internal outcomes and the heavy flag', async () => {
      const { post, entries } = buildApp(pool, { CALL_TIMEOUT_MS: '200' });
      await post('/api/v1/fixture/spin', {});
      await post('/api/v1/fixture/boom', {});
      const calls = entries().filter((e) => e['msg'] === 'tool call');
      expect(calls[0]).toMatchObject({ mode: 'spin', outcome: 'timeout', heavy: true });
      expect(calls[1]).toMatchObject({ mode: 'boom', outcome: 'internal', heavy: false });
    });
  });
});

describe('milestone 2B crypto modes on the real registry', () => {
  const CRYPTO_2B = ['hash', 'token', 'password-hash', 'key-pair', 'encrypt', 'bip39', 'otp', 'password-strength'];
  let realPool: WorkerPool;
  beforeAll(() => {
    realPool = createWorkerPool({ registryModule: '@tooly/tools', maxThreads: 2 });
  });
  afterAll(async () => {
    await realPool.close();
  });

  const secretModes = realRegistry
    .apiModes()
    .filter(({ tool, mode }) => CRYPTO_2B.includes(tool.slug) && mode.secret && mode.runsOn !== 'server');

  it('finds secret modes in every 2B tool that has one', () => {
    expect(new Set(secretModes.map(({ tool }) => tool.slug)).size).toBeGreaterThanOrEqual(6);
  });

  it.each(secretModes.map(({ tool, mode }) => [`${tool.slug}/${mode.id}`, tool, mode] as const))(
    '%s answers with Cache-Control: no-store',
    async (_name, tool, mode) => {
      const body = { ...(mode.example as Record<string, unknown>) };
      const field = mode.binary?.input;
      if (field && body[field] instanceof Uint8Array) body[field] = Buffer.from(body[field]).toString('base64');
      const { post } = buildApp(realPool, {}, realRegistry);
      const res = await post(`/api/v1/${tool.slug}/${mode.id}`, body);
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
    },
  );

  it('keeps the password and the error message out of the log lines of a failing password-hash call', async () => {
    const PASSWORD = 'SENTINEL-PASSWORD-9f3a';
    const { post, lines } = buildApp(realPool, {}, realRegistry);
    const res = await post('/api/v1/password-hash/verify', { password: PASSWORD, hash: 'not-a-bcrypt-hash' });
    expect(res.status).toBe(422);
    const problem = (await res.json()) as Problem;
    expect(problem.detail.length).toBeGreaterThan(0);
    const logged = lines.join('');
    expect(logged).toContain('password-hash');
    expect(logged).not.toContain(PASSWORD);
    expect(logged).not.toContain(problem.detail);
  });

  it('answers a bcrypt hash with an excessive cost as 422 cost-too-high', async () => {
    const { post } = buildApp(realPool, {}, realRegistry);
    const hash = `$2b$31$${'a'.repeat(53)}`;
    const res = await post('/api/v1/password-hash/verify', { password: 'x', hash });
    expect(res.status).toBe(422);
    expect(((await res.json()) as Problem).code).toBe('cost-too-high');
  });
});
