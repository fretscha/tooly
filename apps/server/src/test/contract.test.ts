import { createFixedDeps, registry } from '@tooly/tools';
import * as v from 'valibot';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createWorkerPool, type WorkerPool } from '../worker/pool.ts';
import { buildApp } from './helpers.ts';

let pool: WorkerPool;
beforeAll(() => {
  pool = createWorkerPool({ registryModule: '@tooly/tools', maxThreads: 2 });
});
afterAll(async () => {
  await pool.close();
});

type Target = ReturnType<typeof registry.apiModes>[number];
const targets = registry.apiModes().filter(({ mode }) => mode.runsOn !== 'server');

// Heavy modes run in the worker pool with real randomness, so a heavy mode that draws random bytes cannot be compared
// with a fixed-deps run. Every such mode must be listed here on purpose; all other modes are compared exactly.
const EXPECTED_RELAXED = ['encrypt/encrypt', 'key-pair/generate', 'password-hash/hash'];
const relaxed = new Set<string>();

const toBase64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

// JSON cannot carry bytes, so the request sends the binary field as Base64, as the API documents.
function requestBody({ mode }: Target): Record<string, unknown> {
  const body = { ...(mode.example as Record<string, unknown>) };
  const field = mode.binary?.input;
  if (field && body[field] instanceof Uint8Array) body[field] = toBase64(body[field]);
  return body;
}

function call(target: Target, body: Record<string, unknown>) {
  const { post } = buildApp(pool, {}, registry);
  return post(`/api/v1/${target.tool.slug}/${target.mode.id}`, body);
}

describe.each(targets.map((t) => [`${t.tool.slug}/${t.mode.id}`, t] as const))('contract: %s', (_name, target) => {
  const { mode } = target;

  it('answers its example with exactly what the mode computes', async () => {
    const res = await call(target, requestBody(target));
    expect(res.status).toBe(200);
    const expected = (await mode.run(v.parse(mode.input, mode.example), createFixedDeps())) as Record<string, unknown>;
    const out = mode.binary?.output;
    if (out) {
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(expected[out.field]);
      expect(res.headers.get('content-type')).toBe(expected[out.mimeField]);
      return;
    }
    const json = await res.json();
    // Compare through the documented wire form: bytes as Base64, bigint as decimal strings.
    const toWire = (value: unknown) =>
      JSON.parse(
        JSON.stringify(value, (_k, val: unknown) =>
          val instanceof Uint8Array ? toBase64(val) : typeof val === 'bigint' ? val.toString() : val,
        ),
      ) as unknown;
    const wire = toWire(expected);
    if (mode.heavy) {
      const again = toWire(await mode.run(v.parse(mode.input, mode.example), createFixedDeps({ seed: 2 })));
      if (JSON.stringify(again) !== JSON.stringify(wire)) {
        relaxed.add(`${target.tool.slug}/${mode.id}`);
        expect(v.safeParse(mode.output, json).success).toBe(true);
        return;
      }
    }
    expect(json).toEqual(wire);
  });

  const fields = (mode.example ?? {}) as Record<string, unknown>;
  if (typeof fields['text'] === 'string') {
    it('never answers 500 for an empty text', async () => {
      const res = await call(target, { ...requestBody(target), text: '' });
      expect([200, 422]).toContain(res.status);
    });
  }
});

describe('contract: coverage', () => {
  it('relaxes the exact comparison only for the listed heavy random modes', () => {
    expect([...relaxed].sort()).toEqual(EXPECTED_RELAXED);
  });

  it('exercises at least one binary mode and one heavy mode', () => {
    expect(targets.some(({ mode }) => mode.binary?.input)).toBe(true);
    expect(targets.some(({ mode }) => mode.binary?.output)).toBe(true);
    expect(targets.some(({ mode }) => mode.heavy)).toBe(true);
  });
});
