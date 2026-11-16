import { Writable } from 'node:stream';
import { createFixedDeps } from '@tooly/tools/testing';
import { type Deps, type Registry } from '@tooly/tools';
import { createApp } from '../app.ts';
import { loadConfig } from '../config.ts';
import { createLogger } from '../logger.ts';
import type { WorkerPool } from '../worker/pool.ts';
import { registry as fixtureRegistry } from './fixtures/registry.ts';

/** Task 10's tests exercise tool behaviour, not access control: open both route groups and lift the limits. */
export const OPEN_TEST_ENV: Record<string, string> = {
  API_ENABLED: 'true',
  API_AUTH: 'none',
  SERVER_TOOLS: 'true',
  RATE_LIMIT_PER_MIN: '100000',
  WORKER_THREADS: '64',
  MAX_HEAVY_PER_CLIENT: '63',
};

export interface BuildOptions {
  deps?: Deps;
  /** Pass false to start from the real defaults (API off, tokens required) instead of OPEN_TEST_ENV. */
  open?: boolean;
  /** Default fake socket address; app.request() has no socket, so the real client-IP path needs one supplied. */
  socket?: string;
}

export function buildApp(
  pool: WorkerPool,
  env: Record<string, string> = {},
  registry: Registry = fixtureRegistry,
  options: BuildOptions = {},
) {
  const lines: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _enc, cb) {
      lines.push(chunk.toString());
      cb();
    },
  });
  const config = loadConfig(
    { ...(options.open === false ? {} : OPEN_TEST_ENV), ...env },
    registry.tools.map((t) => t.slug),
  );
  // echo-heavy takes a bigint input, which a JSON request cannot carry; the document builder refuses it on purpose.
  const documentRegistry: Registry = {
    ...registry,
    apiModes: () =>
      registry.apiModes().filter(({ tool, mode }) => !(tool.slug === 'fixture' && mode.id === 'echo-heavy')),
  };
  const app = createApp({
    config,
    registry,
    documentRegistry,
    deps: options.deps ?? createFixedDeps(),
    pool,
    logger: createLogger({ level: 'info', destination }),
  });
  const entries = () => lines.map((l) => JSON.parse(l) as Record<string, unknown>);
  const request = async (path: string, init: RequestInit = {}, socket: string | undefined = options.socket) =>
    await app.request(
      path,
      init,
      socket === undefined ? undefined : { incoming: { socket: { remoteAddress: socket } } },
    );
  const post = (path: string, body: unknown, headers: Record<string, string> = {}, socket?: string) =>
    request(
      path,
      { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) },
      socket,
    );
  return { app, config, lines, entries, post, request };
}
