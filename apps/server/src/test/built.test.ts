import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { Agent, get } from 'node:http';
import { createServer } from 'node:net';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const run = promisify(execFile);
const SERVER_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const WEB_DIST = join(SERVER_DIR, '..', 'web', 'dist');
const CLI_DIR = join(SERVER_DIR, '..', '..', 'packages', 'cli');
const TOKEN = 'built-server-test-token';

let child: ChildProcess | undefined;
let base = '';
let output = '';
let exit: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;

/** PORT must be at least 1 for the server, so ask the OS for a free one first. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() => {
        if (address && typeof address === 'object') resolve(address.port);
        else reject(new Error('could not determine a free port'));
      });
    });
  });
}

/**
 * Ready means: this child printed its own "server started" line for this port and is still running. Racing the child's
 * exit makes a crash (or a foreign process holding the port, which makes the child die with EADDRINUSE) fail at once
 * with the child's output instead of after a timeout, and a stranger answering on the port cannot satisfy the wait.
 */
async function waitForStart(port: number): Promise<void> {
  const marker = `"port":${String(port)},"host":"127.0.0.1"`;
  const started = (async () => {
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      if (output.includes('"msg":"server started"') && output.includes(marker)) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`built server did not log "server started" within 15 s; output:\n${output}`);
  })();
  const died = exit.then(({ code, signal }) => {
    throw new Error(`built server exited early (code ${String(code)}, signal ${String(signal)}); output:\n${output}`);
  });
  await Promise.race([started, died]);
}

// The bundle is what ships in the image, so the test builds it and runs it with a bare `node`, exactly like the
// container does: this is the only place that proves dist/worker.js loads and the vendor path resolves when bundled.
beforeAll(async () => {
  await run('pnpm', ['exec', 'tsdown'], { cwd: SERVER_DIR });
  // The compiler scan below reads the command-line tool's bundle too. CI tests before it builds, so without this the
  // scan depended on a bundle left over from an earlier build.
  await run('pnpm', ['exec', 'tsdown'], { cwd: CLI_DIR });
  const port = await freePort();
  base = `http://127.0.0.1:${String(port)}`;
  const proc = spawn('node', [join(SERVER_DIR, 'dist', 'main.js')], {
    cwd: tmpCwd(),
    env: {
      PATH: process.env['PATH'] ?? '',
      HOST: '127.0.0.1',
      PORT: String(port),
      NODE_ENV: 'production',
      API_ENABLED: 'true',
      API_TOKENS: createHash('sha256').update(TOKEN).digest('hex'),
      WEB_ROOT: WEB_DIST,
      WORKER_THREADS: '2',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child = proc;
  const collect = (d: Buffer): void => {
    output += d.toString();
  };
  proc.stdout.on('data', collect);
  proc.stderr.on('data', collect);
  exit = new Promise((resolve) => {
    proc.on('exit', (code, signal) => {
      resolve({ code, signal });
    });
  });
  await waitForStart(port);
}, 60_000);

function tmpCwd(): string {
  // A neutral working directory proves nothing is resolved relative to the process cwd.
  return '/';
}

afterAll(() => {
  if (child && child.exitCode === null) child.kill('SIGKILL');
});

describe('built server (dist/main.js)', () => {
  it('has the bundle and the worker next to each other', () => {
    expect(existsSync(join(SERVER_DIR, 'dist', 'main.js'))).toBe(true);
    expect(existsSync(join(SERVER_DIR, 'dist', 'worker.js'))).toBe(true);
  });

  it('is running before any request is made', () => {
    expect(child?.exitCode).toBeNull();
    expect(child?.pid).toBeGreaterThan(0);
  });

  it('answers /healthz', async () => {
    const res = await fetch(`${base}/healthz`);
    expect(res.status).toBe(200);
  });

  it('runs a heavy mode in the worker pool', async () => {
    const res = await fetch(`${base}/api/v1/codec/encode`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({ codec: 'base64', text: 'hi' }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: 'aGk=' });
  });

  it('carries the expected Scalar hash inside the bundle instead of reading it from beside the file', () => {
    const record = JSON.parse(readFileSync(join(SERVER_DIR, 'vendor', 'scalar', 'VENDORED.json'), 'utf8')) as {
      sha256: string;
    };
    expect(readFileSync(join(SERVER_DIR, 'dist', 'main.js'), 'utf8')).toContain(record.sha256);
  });

  it('serves the docs page and the verified Scalar bundle', async () => {
    const page = await fetch(`${base}/api/docs`);
    expect(page.status).toBe(200);
    const script = await fetch(`${base}/api/docs/scalar.js`);
    expect(script.status).toBe(200);
    expect((await script.arrayBuffer()).byteLength).toBeGreaterThan(100_000);
  });

  it('exits 0 promptly on SIGTERM while a keep-alive connection is open', async () => {
    // An idle keep-alive socket would hold server.close() open if shutdown did not close idle connections.
    const keepAlive = new Agent({ keepAlive: true });
    await new Promise<void>((resolve, reject) => {
      get(`${base}/healthz`, { agent: keepAlive }, (res) => {
        res.resume();
        res.on('end', resolve);
      }).on('error', reject);
    });
    const started = Date.now();
    child?.kill('SIGTERM');
    const { code, signal } = await exit;
    expect({ code, signal }).toEqual({ code: 0, signal: null });
    expect(Date.now() - started).toBeLessThan(3000);
    expect(output).toContain('shutting down');
  });
});

describe('licence file generated by the build', () => {
  it('has a section for every third-party package that was inlined into dist/', () => {
    const dist = join(SERVER_DIR, 'dist');
    const bundled = new Set<string>();
    for (const file of readdirSync(dist).filter((f) => f.endsWith('.js'))) {
      const code = readFileSync(join(dist, file), 'utf8');
      for (const m of code.matchAll(/node_modules\/\.pnpm\/[^/]+\/node_modules\/((?:@[^/]+\/)?[^/]+)/g)) {
        if (m[1] && !m[1].startsWith('@tooly/')) bundled.add(m[1]);
      }
    }
    const licences = readFileSync(join(dist, 'THIRD_PARTY_LICENSES.txt'), 'utf8');
    // The ten packages that arrive through @tooly/core and @tooly/tools must be among them.
    for (const name of [
      'he',
      'jose',
      'lossless-json',
      'nanoid',
      'punycode',
      'tr46',
      'uint8array-extras',
      'ulid',
      'uuid',
      'yaml',
    ]) {
      expect(bundled, `${name} is inlined`).toContain(name);
    }
    const missing = [...bundled].filter(
      (name) => !new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}@\\S+ \\(`, 'm').test(licences),
    );
    expect(missing).toEqual([]);
  });

  it('also covers piscina and the vendored Scalar bundle', () => {
    const licences = readFileSync(join(SERVER_DIR, 'dist', 'THIRD_PARTY_LICENSES.txt'), 'utf8');
    expect(licences).toMatch(/^piscina \(/m);
    // Its data is a committed extract, not an inlined module, so only the build config can put its notice here.
    expect(licences).toMatch(/^oui-data \(\d+\.\d+\.\d+\)/m);
    expect(licences).toContain('vendor/scalar/LICENSE');
  });

  it('carries the Apache License text that the libphonenumber-js numbering metadata falls under', () => {
    const licences = readFileSync(join(SERVER_DIR, 'dist', 'THIRD_PARTY_LICENSES.txt'), 'utf8');
    expect(licences).toMatch(
      /^libphonenumber-js \(\d+\.\d+\.\d+\) - numbering metadata derived from Google libphonenumber \(Apache-2\.0\)$/m,
    );
    expect(licences).toContain("derives from Google's libphonenumber");
    expect(licences).toContain('TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION');
  });

  it('passes on the NOTICE file of mathjs, which its Apache-2.0 licence requires', () => {
    const licences = readFileSync(join(SERVER_DIR, 'dist', 'THIRD_PARTY_LICENSES.txt'), 'utf8');
    expect(licences).toMatch(/^mathjs@\S+ \(Apache-2\.0\)\n-+\n[\s\S]*?NOTICE file:\n\nmath\.js\n[\s\S]*?Jos de Jong/m);
  });

  it('carries the MIT text of ibantools, which declares "MIT or MPL-2.0", and no MPL text', () => {
    const licences = readFileSync(join(SERVER_DIR, 'dist', 'THIRD_PARTY_LICENSES.txt'), 'utf8');
    const start = licences.indexOf('ibantools@');
    expect(start).toBeGreaterThan(-1);
    const next = licences.indexOf('\n------', licences.indexOf('\n------', start) + 1);
    const section = licences.slice(start, next);
    expect(section).toContain('ibantools@4.5.4 (MIT or MPL-2.0, taken under MIT)');
    expect(section).toContain('Permission is hereby granted, free of charge');
    expect(section).not.toContain('Mozilla');
  });

  it('ships no TypeScript compiler, which email-normalizer declares as a dependency and never imports', () => {
    // The same diagnostic text as NEVER_SHIPPED['typescript'] in apps/web/scripts/bundleChecks.ts (its test ties it to
    // the installed compiler). The server's bundle and the command-line tool's bundle are both scanned.
    const marker = "A 'return' statement can only be used within a function body";
    const dirs = [join(SERVER_DIR, 'dist'), join(CLI_DIR, 'dist')];
    for (const dir of dirs) {
      const files = readdirSync(dir).filter((name) => name.endsWith('.js'));
      // An empty scan would pass for any marker.
      expect(files.length, `${dir} holds scripts`).toBeGreaterThan(0);
      for (const name of files) expect(readFileSync(join(dir, name), 'utf8'), `${dir}/${name}`).not.toContain(marker);
    }
  });
});
