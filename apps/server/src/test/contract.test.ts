import { decryptText, verifyPassword } from '@tooly/core';
import { createFixedDeps } from '@tooly/tools/testing';
import { registry } from '@tooly/tools';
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
// The CLI contract test (`RANDOM_OUTPUT` in packages/cli/src/run.test.ts) relaxes only key-pair/generate: it runs every
// mode in-process with fixed deps, so only a mode that ignores Deps differs there, while here the heavy modes run in the
// pool with the server's real random source.
const EXPECTED_RELAXED = ['encrypt/encrypt', 'key-pair/generate', 'password-hash/hash'];
const relaxed = new Set<string>();

const der = (pem: string) => Buffer.from(pem.replace(/-----[^-]+-----|\s/g, ''), 'base64');
const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };

// A relaxed mode cannot be compared exactly, so it must show that its output works: schema alone would accept a
// ciphertext that does not decrypt or a hash of another password. A relaxed mode without an entry here fails.
const FUNCTIONAL_CHECKS: Record<
  string,
  (json: Record<string, unknown>, example: Record<string, unknown>) => Promise<void>
> = {
  'encrypt/encrypt': async (json, example) => {
    const plain = await decryptText({
      ciphertext: String(json['ciphertext']),
      passphrase: String(example['passphrase']),
    });
    expect(plain).toEqual({ text: example['text'], format: 'tooly-v1' });
  },
  'password-hash/hash': (json, example) => {
    const hash = String(json['hash']);
    expect(verifyPassword({ password: String(example['password']), hash })).toBe(true);
    expect(Number(/^\$2[aby]\$(\d{2})\$/.exec(hash)?.[1])).toBe(example['cost']);
    return Promise.resolve();
  },
  'key-pair/generate': async (json) => {
    const publicKey = await crypto.subtle.importKey('spki', der(String(json['publicKey'])), RSA, false, ['verify']);
    const privateKey = await crypto.subtle.importKey('pkcs8', der(String(json['privateKey'])), RSA, false, ['sign']);
    const data = new TextEncoder().encode('tooly contract');
    const signature = await crypto.subtle.sign(RSA, privateKey, data);
    expect(await crypto.subtle.verify(RSA, publicKey, signature, data)).toBe(true);
  },
};

// The browser-only modes of milestone 2E: neither contract test runs them.
const BROWSER_ONLY_2E = [
  'keycode/watch',
  'device-info/show',
  'emoji/search',
  'benchmark/build',
  'rich-text/edit',
  'camera/record',
];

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
        const name = `${target.tool.slug}/${mode.id}`;
        relaxed.add(name);
        expect(v.safeParse(mode.output, json).success).toBe(true);
        const check = FUNCTIONAL_CHECKS[name];
        expect(check, `${name} is relaxed but has no functional check`).toBeDefined();
        await check?.(json as Record<string, unknown>, mode.example as Record<string, unknown>);
        return;
      }
    }
    expect(json).toEqual(wire);
  });

  const fields = (mode.example ?? {}) as Record<string, unknown>;
  if (typeof fields['text'] === 'string') {
    it('never answers 500 for an empty text', async () => {
      const res = await call(target, { ...requestBody(target), text: '' });
      // A schema that demands at least one character (the QR code) refuses an empty text as invalid input; any other
      // schema lets it reach the mode, which answers or refuses it itself.
      const refused = !v.safeParse(mode.input, { ...fields, text: '' }).success;
      expect(refused ? [400] : [200, 422]).toContain(res.status);
    });
  }
});

describe('contract: coverage', () => {
  it('relaxes the exact comparison only for the listed heavy random modes', () => {
    expect([...relaxed].sort()).toEqual(EXPECTED_RELAXED);
    expect(Object.keys(FUNCTIONAL_CHECKS).sort()).toEqual(EXPECTED_RELAXED);
  });

  it('runs every mode of milestone 2D through the contract, and relaxes none of them', () => {
    const names = targets.map(({ tool, mode }) => `${tool.slug}/${mode.id}`);
    for (const slug of [
      'date-time',
      'cron',
      'eta',
      'units',
      'base',
      'roman',
      'math',
      'iban',
      'email-normalize',
      'phone',
    ]) {
      const modes = registry.getTool(slug)?.modes.filter((mode) => mode.api !== false) ?? [];
      expect(modes.length, `${slug} has API modes`).toBeGreaterThan(0);
      for (const mode of modes) {
        expect(names, `${slug}/${mode.id}`).toContain(`${slug}/${mode.id}`);
        expect(EXPECTED_RELAXED, `${slug}/${mode.id}`).not.toContain(`${slug}/${mode.id}`);
      }
    }
  });

  it('runs every API mode of milestone 2E through the contract, relaxes none, and leaves out the six browser-only ones', () => {
    const names = targets.map(({ tool, mode }) => `${tool.slug}/${mode.id}`);
    for (const slug of [
      'url',
      'user-agent',
      'meta-tags',
      'http-status',
      'mime',
      'safelink',
      'basic-auth',
      'markdown',
      'qr',
      'color',
      'svg-placeholder',
      'containers',
      'chmod',
      'git-cheat-sheet',
    ]) {
      const modes = registry.getTool(slug)?.modes ?? [];
      expect(modes.length, `${slug} has modes`).toBeGreaterThan(0);
      for (const mode of modes) {
        expect(mode.api, `${slug}/${mode.id} has an API`).not.toBe(false);
        expect(names, `${slug}/${mode.id}`).toContain(`${slug}/${mode.id}`);
        expect(EXPECTED_RELAXED, `${slug}/${mode.id}`).not.toContain(`${slug}/${mode.id}`);
      }
    }
    for (const name of BROWSER_ONLY_2E) {
      const [slug, id] = name.split('/');
      expect(registry.getMode(slug ?? '', id ?? '')?.mode.api, name).toBe(false);
      expect(names).not.toContain(name);
    }
  });

  it('leaves out the stopwatch, which has no API', () => {
    expect(registry.getMode('stopwatch', 'run')?.mode.api).toBe(false);
    expect(targets.map(({ tool }) => tool.slug)).not.toContain('stopwatch');
  });

  it('exercises at least one binary mode and one heavy mode', () => {
    expect(targets.some(({ mode }) => mode.binary?.input)).toBe(true);
    expect(targets.some(({ mode }) => mode.binary?.output)).toBe(true);
    expect(targets.some(({ mode }) => mode.heavy)).toBe(true);
  });
});

describe('contract: pdf-signature/check', () => {
  const target = targets.find(({ tool, mode }) => tool.slug === 'pdf-signature' && mode.id === 'check');
  const example = (target?.mode.example as { data: Uint8Array } | undefined)?.data ?? new Uint8Array();

  const octets = (body: Uint8Array) =>
    buildApp(pool, {}, registry).request('/api/v1/pdf-signature/check', {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body,
    });

  it('is in the API with a binary request body, compared exactly', () => {
    expect(target?.mode.binary).toEqual({ input: 'data' });
    expect(EXPECTED_RELAXED).not.toContain('pdf-signature/check');
  });

  it('answers the example sent as raw bytes with what the mode computes', async () => {
    const res = await octets(example);
    expect(res.status).toBe(200);
    const mode = target?.mode;
    if (!mode) throw new Error('pdf-signature/check is not an API mode');
    expect(await res.json()).toEqual(await mode.run(v.parse(mode.input, mode.example), createFixedDeps()));
  });

  // Documented: with the default MAX_BODY_BYTES (1 MiB) the API refuses larger PDFs; an operator raises the limit.
  it('refuses a 2 MiB body with 413 payload-too-large under the default MAX_BODY_BYTES', async () => {
    const body = new Uint8Array(2 * 1_048_576).fill(0x20);
    body.set(new TextEncoder().encode('%PDF-1.7\n'));
    const res = await octets(body);
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ type: 'urn:tooly:problem:payload-too-large' });
  });
});
