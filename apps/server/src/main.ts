import type { Server } from 'node:http';
import { serve } from '@hono/node-server';
import { registry, createDefaultDeps } from '@tooly/tools';
import { createNodeDnsResolver } from '@tooly/tools/node';
import { createApp } from './app.ts';
import { ConfigError, loadConfig, redactConfig, startupWarnings } from './config.ts';
import { createLogger } from './logger.ts';
import { createWorkerPool } from './worker/pool.ts';

const FORCE_EXIT_MS = 10_000;

let config;
try {
  config = loadConfig(
    process.env,
    registry.tools.map((t) => t.slug),
  );
} catch (error) {
  if (error instanceof ConfigError) {
    for (const p of error.problems) console.error(p);
    process.exit(1);
  }
  throw error;
}

const logger = createLogger({ level: config.logLevel });
for (const warning of startupWarnings(config)) logger.warn(warning);

const pool = createWorkerPool({ registryModule: '@tooly/tools', maxThreads: config.workerThreads });

const deps = createDefaultDeps({
  dns: createNodeDnsResolver({ servers: config.dnsServers, timeoutMs: config.callTimeoutMs }),
});
const app = createApp({ config, registry, deps, pool, logger });

// No createServer option is passed, so this is a plain http.Server.
const server = serve({ fetch: app.fetch, port: config.port, hostname: '0.0.0.0' }, () => {
  logger.info({ config: redactConfig(config) }, 'server started');
}) as Server;

let shuttingDown = false;

function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'shutting down');
  setTimeout(() => {
    logger.error('forced exit after shutdown timeout');
    process.exit(1);
  }, FORCE_EXIT_MS).unref();
  server.close((error) => {
    if (error) logger.error({ err: { message: error.message, stack: error.stack } }, 'error closing server');
    pool
      .close()
      .catch((e: unknown) => {
        logger.error(
          { err: e instanceof Error ? { message: e.message, stack: e.stack } : String(e) },
          'pool close failed',
        );
      })
      .finally(() => process.exit(0));
  });
  server.closeIdleConnections();
}

process.on('SIGTERM', () => {
  shutdown('SIGTERM');
});
process.on('SIGINT', () => {
  shutdown('SIGINT');
});
