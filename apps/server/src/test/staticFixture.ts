import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFixedDeps } from '@tooly/tools/testing';
import { registry } from '@tooly/tools';
import { Writable } from 'node:stream';
import type { Hono } from 'hono';
import { createApp, type AppDeps } from '../app.ts';
import { loadConfig } from '../config.ts';
import { createLogger } from '../logger.ts';
import { loadAssets } from '../static/assets.ts';
import type { WorkerPool } from '../worker/pool.ts';

export const LOGO_BYTES = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]),
  Buffer.from('/__TOOLY_BASE__'),
  Buffer.from([0x00, 0x01]),
]);

export interface Fixture {
  root: string;
  outside: string;
  symlinked: boolean;
  cleanup: () => Promise<void>;
}

/** A hand-made stand-in for the Astro build; the real web app is built in a later task. */
export async function createFixture(): Promise<Fixture> {
  const dir = await mkdtemp(join(tmpdir(), 'tooly-static-'));
  const root = join(dir, 'web');
  const outside = join(dir, 'outside');
  await mkdir(join(root, '_astro'), { recursive: true });
  await mkdir(join(root, 'de'), { recursive: true });
  await mkdir(join(root, 'api'));
  await mkdir(join(root, 'internal'));
  await mkdir(outside);
  await writeFile(join(outside, 'secret.txt'), 'outside-secret');
  await writeFile(
    join(root, 'index.html'),
    '<!doctype html><script src="/__TOOLY_BASE__/_astro/a.js"></script><a href="/__TOOLY_BASE__">home</a>',
  );
  await writeFile(join(root, 'codec.html'), '<h1>codec /__TOOLY_BASE__/x</h1>');
  await writeFile(join(root, '404.html'), '<h1>not found</h1>');
  await writeFile(join(root, 'de', 'index.html'), '<h1>deutsch</h1>');
  await writeFile(join(root, '_astro', 'a.js'), 'console.log("/__TOOLY_BASE__/_astro/b.js");');
  await writeFile(join(root, '_astro', 'logo.png'), LOGO_BYTES);
  await writeFile(join(root, 'favicon.svg'), '<svg><a href="/__TOOLY_BASE__/x"/></svg>');
  await writeFile(join(root, 'api', 'x.html'), 'static-api-body');
  await writeFile(join(root, 'internal', 'y.html'), 'static-internal-body');
  await writeFile(join(root, 'config.json'), '{"sentinel":"from-build-file"}');
  await writeFile(join(root, '.secret'), 'dotfile');
  let symlinked = true;
  try {
    await symlink(outside, join(root, 'linked-dir'));
    await symlink(join(outside, 'secret.txt'), join(root, 'linked.txt'));
  } catch {
    symlinked = false;
  }
  return { root, outside, symlinked, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

const pool: WorkerPool = { run: () => Promise.reject(new Error('unused')), close: () => Promise.resolve() };

export async function buildStaticApp(
  webRoot: string,
  env: Record<string, string> = {},
  extend?: AppDeps['extend'],
): Promise<{ app: Hono; lines: string[] }> {
  const lines: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _enc, cb) {
      lines.push(chunk.toString());
      cb();
    },
  });
  const config = loadConfig(
    { ...env, WEB_ROOT: webRoot },
    registry.tools.map((t) => t.slug),
  );
  const assets = await loadAssets(webRoot, config.basePath);
  const app = createApp({
    config,
    registry,
    deps: createFixedDeps(),
    pool,
    logger: createLogger({ level: 'info', destination }),
    assets,
    ...(extend ? { extend } : {}),
  });
  return { app, lines };
}
