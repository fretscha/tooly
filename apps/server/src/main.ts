import type { Server } from 'node:http';
import { serve } from '@hono/node-server';
import { registry, createDefaultDeps } from '@tooly/tools';
import { createNodeDnsResolver } from '@tooly/tools/node';
import { stat } from 'node:fs/promises';
import { createApp } from './app.ts';
import { ConfigError, loadConfig, redactConfig, startupWarnings } from './config.ts';
import { createLogger } from './logger.ts';
import { loadAssets, type Asset } from './static/assets.ts';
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
// A missing build is a legitimate API-only deployment; a present but broken one (no index.html, over the size cap)
// is a deployment mistake and must stop the server.
async function loadWebBuild(webRoot: string, basePath: string): Promise<Map<string, Asset> | undefined> {
  try {
    await stat(webRoot);
  } catch {
    logger.warn(`web build not found at ${webRoot}; serving API only`);
    return undefined;
  }
  try {
    const assets = await loadAssets(webRoot, basePath, {
      onReservedIgnored: (count) => {
        logger.warn(`ignored ${String(count)} files under reserved paths api/ and internal/`);
      },
    });
    let bytes = 0;
    for (const asset of assets.values()) bytes += asset.body.byteLength;
    logger.info({ files: assets.size, bytes }, 'web build loaded');
    return assets;
  } catch (error) {
    logger.fatal({ err: error instanceof Error ? { message: error.message } : String(error) }, 'invalid web build');
    process.exit(1);
  }
}

const assets = await loadWebBuild(config.webRoot, config.basePath);
const app = createApp({ config, registry, deps, pool, logger, ...(assets ? { assets } : {}) });

// No createServer option is passed, so this is a plain http.Server.
const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, () => {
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
