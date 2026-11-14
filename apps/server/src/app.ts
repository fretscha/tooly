import { randomUUID } from 'node:crypto';
import type { Deps, Registry } from '@tooly/tools';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { Config } from './config.ts';
import type { Logger } from './logger.ts';
import { mountApiGroups } from './api/mount.ts';
import { allowedHosts } from './middleware/allowedHosts.ts';
import { mutateHeaders } from './middleware/mutableResponse.ts';
import { securityHeaders } from './middleware/securityHeaders.ts';
import { problem, type ProblemCode } from './problem.ts';
import type { Asset } from './static/assets.ts';
import { mountStatic } from './static/serve.ts';
import type { WorkerPool } from './worker/pool.ts';

export interface AppDeps {
  config: Config;
  registry: Registry;
  deps: Deps;
  pool: WorkerPool;
  logger: Logger;
  /**
   * The registry the OpenAPI document is generated from. Defaults to `registry`; tests with fixture modes that have
   * no JSON form pass a reduced one.
   */
  documentRegistry?: Registry;
  /** Called with the base-path sub-app before the catch-all 404; later tasks and tests add routes here. */
  extend?: (base: Hono) => void;
  /** The loaded web build (`loadAssets`). Without it only the API is served and other paths answer the JSON 404. */
  assets?: Map<string, Asset>;
}

const HTTP_PROBLEMS: Record<number, { code: ProblemCode; detail: string }> = {
  401: { code: 'unauthorized', detail: 'Authentication is required.' },
  404: { code: 'not-found', detail: 'No such resource.' },
  413: { code: 'payload-too-large', detail: 'The request body is too large.' },
  415: { code: 'unsupported-media-type', detail: 'The request content type is not supported.' },
};

// Fixed text per code: the exception's own message may echo user input or library internals.
function httpExceptionProblem(status: number): { code: ProblemCode; detail: string } {
  if (status >= 500) return { code: 'internal', detail: 'An unexpected error occurred.' };
  return HTTP_PROBLEMS[status] ?? { code: 'validation', detail: 'The request is invalid.' };
}

export type AppEnv = {
  Variables: {
    requestId: string;
    /** Rate-limit bucket of the client (IPv6 grouped by /64). */
    clientKey: string;
    /** Opaque id of the authenticated token; absent when the request is not token-authenticated. */
    callerId?: string;
    /** Key for per-caller limits after auth: the token's caller id when there is one, else the client key. */
    rateKey: string;
  };
};

// A heavy mode runs in a worker without a DNS resolver, and server-side modes need one: refuse the combination.
function assertNoHeavyServerModes(registry: Registry): void {
  for (const { tool, mode } of registry.apiModes()) {
    if (mode.heavy && mode.runsOn === 'server') {
      throw new Error(`${tool.slug}/${mode.id}: a mode cannot be both heavy (worker pool) and runsOn "server"`);
    }
  }
}

export function createApp(d: AppDeps): Hono {
  const { config, logger } = d;
  assertNoHeavyServerModes(d.registry);
  const app = new Hono<AppEnv>();

  app.use(securityHeaders);

  app.use(async (c, next) => {
    // Never trust or echo a client-supplied id: it would allow log forging.
    const requestId = randomUUID();
    c.set('requestId', requestId);
    c.header('x-request-id', requestId);
    const started = performance.now();
    await next();
    // c.header() before next() is only merged for c.json/c.text; handlers returning a raw Response need this.
    mutateHeaders(c, (headers) => {
      headers.set('x-request-id', requestId);
    });
    logger.info(
      {
        requestId,
        method: c.req.method,
        // Pathname only: query strings can carry user data.
        path: new URL(c.req.url).pathname,
        status: c.res.status,
        durationMs: Math.round(performance.now() - started),
      },
      'request',
    );
  });

  app.onError((error, c) => {
    if (error instanceof HTTPException) {
      const { code, detail } = httpExceptionProblem(error.status);
      logger.warn({ requestId: c.get('requestId'), status: error.status }, 'http exception');
      return problem(c, error.status, code, detail);
    }
    // The response is fixed text: error messages and causes (which may wrap third-party errors) never leave the
    // process.
    logger.error(
      { requestId: c.get('requestId'), err: { name: error.name, message: error.message, stack: error.stack } },
      'unhandled error',
    );
    return problem(c, 500, 'internal', 'An unexpected error occurred.');
  });

  app.get('/healthz', (c) => c.json({ status: 'ok' }));
  // After /healthz on purpose: the probe is usually addressed by IP or an internal name.
  app.use(allowedHosts(config.allowedHosts, config.trustProxy));

  const base = new Hono<AppEnv>();
  mountApiGroups(base, d);
  d.extend?.(base as unknown as Hono);
  if (d.assets) mountStatic(base, { config, registry: d.registry, assets: d.assets, logger });
  else base.all('*', (c) => problem(c, 404, 'not-found', 'No such resource.'));
  app.route(config.basePath || '/', base);

  app.all('*', (c) => problem(c, 404, 'not-found', 'No such resource.'));

  return app as unknown as Hono;
}
