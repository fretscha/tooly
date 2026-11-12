import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { Agent, get } from 'node:http';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const run = promisify(execFile);
const SERVER_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const WEB_DIST = join(SERVER_DIR, '..', 'web', 'dist');
const PORT = 4321;
const BASE = `http://127.0.0.1:${String(PORT)}`;
const TOKEN = 'built-server-test-token';

let child: ChildProcess;
let output = '';
let exit: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;

async function waitForHealthy(): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(`${BASE}/healthz`)).ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`built server did not become healthy within 15 s; output so far:\n${output}`);
}

// The bundle is what ships in the image, so the test builds it and runs it with a bare `node`, exactly like the
// container does: this is the only place that proves dist/worker.js loads and the vendor path resolves when bundled.
beforeAll(async () => {
  await run('pnpm', ['exec', 'tsdown'], { cwd: SERVER_DIR });
  child = spawn('node', [join(SERVER_DIR, 'dist', 'main.js')], {
    cwd: tmpCwd(),
    env: {
      PATH: process.env['PATH'] ?? '',
      HOST: '127.0.0.1',
      PORT: String(PORT),
      NODE_ENV: 'production',
      API_ENABLED: 'true',
      API_TOKENS: createHash('sha256').update(TOKEN).digest('hex'),
      WEB_ROOT: WEB_DIST,
      WORKER_THREADS: '2',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const collect = (d: Buffer): void => {
    output += d.toString();
  };
  child.stdout?.on('data', collect);
  child.stderr?.on('data', collect);
  exit = new Promise((resolve) => {
    child.on('exit', (code, signal) => {
      resolve({ code, signal });
    });
  });
  await waitForHealthy();
}, 60_000);

function tmpCwd(): string {
  // A neutral working directory proves nothing is resolved relative to the process cwd.
  return '/';
}

afterAll(() => {
  if (child.exitCode === null) child.kill('SIGKILL');
});

describe('built server (dist/main.js)', () => {
  it('has the bundle and the worker next to each other', () => {
    expect(existsSync(join(SERVER_DIR, 'dist', 'main.js'))).toBe(true);
    expect(existsSync(join(SERVER_DIR, 'dist', 'worker.js'))).toBe(true);
  });

  it('answers /healthz', async () => {
    const res = await fetch(`${BASE}/healthz`);
    expect(res.status).toBe(200);
  });

  it('runs a heavy mode in the worker pool', async () => {
    const res = await fetch(`${BASE}/api/v1/codec/encode`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({ codec: 'base64', text: 'hi' }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: 'aGk=' });
  });

  it('serves the docs page and the verified Scalar bundle', async () => {
    const page = await fetch(`${BASE}/api/docs`);
    expect(page.status).toBe(200);
    const script = await fetch(`${BASE}/api/docs/scalar.js`);
    expect(script.status).toBe(200);
    expect((await script.arrayBuffer()).byteLength).toBeGreaterThan(100_000);
  });

  it('exits 0 promptly on SIGTERM while a keep-alive connection is open', async () => {
    // An idle keep-alive socket would hold server.close() open if shutdown did not close idle connections.
    const keepAlive = new Agent({ keepAlive: true });
    await new Promise<void>((resolve, reject) => {
      get(`${BASE}/healthz`, { agent: keepAlive }, (res) => {
        res.resume();
        res.on('end', resolve);
      }).on('error', reject);
    });
    const started = Date.now();
    child.kill('SIGTERM');
    const { code, signal } = await exit;
    expect({ code, signal }).toEqual({ code: 0, signal: null });
    expect(Date.now() - started).toBeLessThan(3000);
    expect(output).toContain('shutting down');
  });
});
