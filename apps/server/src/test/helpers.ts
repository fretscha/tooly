import { Writable } from 'node:stream';
import { createFixedDeps, createRegistry, type Registry } from '@tooly/tools';
import { createApp } from '../app.ts';
import { loadConfig } from '../config.ts';
import { createLogger } from '../logger.ts';
import type { WorkerPool } from '../worker/pool.ts';
import { registry as fixtureRegistry } from './fixtures/registry.ts';

export function buildApp(pool: WorkerPool, env: Record<string, string> = {}, registry: Registry = fixtureRegistry) {
  const lines: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _enc, cb) {
      lines.push(chunk.toString());
      cb();
    },
  });
  const config = loadConfig(
    env,
    registry.tools.map((t) => t.slug),
  );
  const app = createApp({
    config,
    registry,
    deps: createFixedDeps(),
    pool,
    logger: createLogger({ level: 'info', destination }),
  });
  const entries = () => lines.map((l) => JSON.parse(l) as Record<string, unknown>);
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    app.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  return { app, lines, entries, post };
}

export { createRegistry };
