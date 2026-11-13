import type { ModeDef, ToolDef } from '@tooly/tools';
import { bodyLimit } from 'hono/body-limit';
import type { Context, Hono } from 'hono';
import type { AppDeps, AppEnv } from '../app.ts';
import { tokenAuth } from '../middleware/auth.ts';
import { clientKey } from '../middleware/clientIp.ts';
import { createHeavyLimiter } from '../middleware/heavyLimit.ts';
import { rateLimit } from '../middleware/rateLimit.ts';
import { requireJson, sameOrigin } from '../middleware/sameOrigin.ts';
import { problem } from '../problem.ts';
import { mountDocs, serverVersion } from './docs.ts';
import { buildOpenApi } from './openapi.ts';
import { mountToolRoutes } from './routes.ts';

type Target = { tool: ToolDef; mode: ModeDef };

const API_PREFIX = '/api/v1';
const INTERNAL_PREFIX = '/internal/tools';
// The IP limiter in front of auth is only a flood guard; the per-token limiter carries the real quota.
const IP_FLOOD_FACTOR = 5;

/**
 * Wires the two tool route groups. Per group the order is: client key, rate limit, auth (API only), body cap, handler.
 * Limiting runs before auth so unauthenticated floods are throttled too, and body reading comes last so nobody is
 * made to upload a megabyte before being told no.
 */
export function mountApiGroups(base: Hono<AppEnv>, d: AppDeps): void {
  const { config, registry } = d;
  const disabledTools: ReadonlySet<string> = new Set(config.toolsDisabled);
  const enabled = (target: Target) => !disabledTools.has(target.tool.slug);

  const heavy = createHeavyLimiter(config.maxHeavyPerClient);
  const routeOptions = {
    disabledTools,
    acquireHeavy: (c: Context<AppEnv>) => heavy.acquire(c.get('rateKey')),
  };

  const identify = async (c: Context<AppEnv>, next: () => Promise<void>) => {
    c.set('clientKey', clientKey(c, config.trustProxy));
    c.set('rateKey', c.get('clientKey'));
    await next();
  };
  const capBody = bodyLimit({
    maxSize: config.maxBodyBytes,
    // Fixed text: nothing about the request (not even its size) is echoed back.
    onError: (c) => problem(c, 413, 'payload-too-large', 'The request body is too large.'),
  });
  const byClient = (c: Context<AppEnv>) => c.get('clientKey');
  const byCaller = (c: Context<AppEnv>) => c.get('rateKey');

  if (config.apiEnabled) {
    const targets = registry.apiModes().filter((t) => enabled(t) && (config.serverTools || t.mode.runsOn !== 'server'));
    const useToken = config.apiAuth === 'token';
    const floodLimit = rateLimit({
      perMinute: useToken ? config.rateLimitPerMinute * IP_FLOOD_FACTOR : config.rateLimitPerMinute,
      key: byClient,
    });
    // The document and the docs page are public but registered first, with the same flood limiter, so that they
    // are throttled per client like everything else yet never reach the token check below.
    mountDocs(base, {
      logger: d.logger,
      guard: async (c, next) => {
        await identify(c, () => Promise.resolve());
        return floodLimit(c, next);
      },
      document: {
        ...buildOpenApi(d.documentRegistry ?? registry, {
          includeServerModes: config.serverTools,
          version: serverVersion(),
          disabledTools: config.toolsDisabled,
        }),
        servers: [{ url: config.basePath || '/' }],
      },
    });
    base.use(`${API_PREFIX}/*`, identify);
    base.use(`${API_PREFIX}/*`, floodLimit);
    if (useToken) {
      base.use(`${API_PREFIX}/*`, tokenAuth(config.apiTokenHashes));
      base.use(`${API_PREFIX}/*`, async (c, next) => {
        c.set('rateKey', `token:${c.get('callerId') ?? ''}`);
        await next();
      });
      base.use(`${API_PREFIX}/*`, rateLimit({ perMinute: config.rateLimitPerMinute, key: byCaller }));
    }
    base.use(`${API_PREFIX}/*`, capBody);
    mountToolRoutes(base, API_PREFIX, targets, d, routeOptions);
  } else {
    base.all('/api/*', (c) => problem(c, 404, 'disabled', 'The API is disabled on this server.'));
  }

  if (config.serverTools) {
    const targets = registry.tools
      .filter((tool) => !disabledTools.has(tool.slug))
      .flatMap((tool) => tool.modes.filter((mode) => mode.runsOn === 'server').map((mode) => ({ tool, mode })));
    base.use(`${INTERNAL_PREFIX}/*`, identify);
    base.use(`${INTERNAL_PREFIX}/*`, rateLimit({ perMinute: config.rateLimitPerMinute, key: byClient }));
    base.use(`${INTERNAL_PREFIX}/*`, sameOrigin(config.trustProxy));
    base.use(`${INTERNAL_PREFIX}/*`, requireJson);
    base.use(`${INTERNAL_PREFIX}/*`, capBody);
    mountToolRoutes(base, INTERNAL_PREFIX, targets, d, routeOptions);
  } else {
    base.all('/internal/*', (c) => problem(c, 404, 'disabled', 'Server-side tools are disabled on this server.'));
  }
}
