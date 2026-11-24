import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import type { SiteOptions } from './fixtures.ts';
import { FAKE_CAMERA_ARGS, HOST, PORTS, REPO_ROOT, SUBPATH_BASE, WEB_DIST, ensureStaticDist } from './support/env.ts';

// Fail fast, before any server starts: the two tooly servers serve the existing build and never build it themselves.
if (!existsSync(join(WEB_DIST, 'index.html'))) {
  throw new Error(`[e2e] ${join(WEB_DIST, 'index.html')} is missing. Run "pnpm build" first, then "pnpm e2e".`);
}

/**
 * Every setting the server reads is listed so that a value left in the developer's shell (PORT, BASE_PATH, API_TOKENS,
 * ...) cannot leak into a test server: the server treats an empty value as "not set".
 */
// Skipped for `playwright test --list`, which starts nothing and runs no teardown.
if (!process.argv.includes('--list')) ensureStaticDist();

const SERVER_VARIABLES = [
  'PORT',
  'HOST',
  'BASE_PATH',
  'WEB_ROOT',
  'SERVER_TOOLS',
  'API_ENABLED',
  'API_AUTH',
  'API_TOKENS',
  'RATE_LIMIT_PER_MIN',
  'DNS_SERVERS',
  'ALLOWED_HOSTS',
  'DEFAULT_LOCALE',
  'LOG_LEVEL',
  'CALL_TIMEOUT_MS',
  'WORKER_THREADS',
  'MAX_BODY_BYTES',
  'MAX_OUTPUT_BYTES',
  'MAX_HEAVY_PER_CLIENT',
  'TRUST_PROXY',
  'TOOLS_DISABLED',
  'TOOLS_ENABLED',
  'CUSTOM_LINKS',
];

function serverEnv(settings: Record<string, string>): Record<string, string> {
  return { ...Object.fromEntries(SERVER_VARIABLES.map((name) => [name, ''])), ...settings };
}

const toolyServer = (port: number, settings: Record<string, string>) => ({
  command: 'node apps/server/src/main.ts',
  cwd: REPO_ROOT,
  url: `http://${HOST}:${String(port)}/healthz`,
  // A server that is already running would be tested instead of the one built from this checkout.
  reuseExistingServer: false,
  gracefulShutdown: { signal: 'SIGTERM' as const, timeout: 5000 },
  timeout: 30_000,
  env: serverEnv({
    PORT: String(port),
    HOST,
    WEB_ROOT: WEB_DIST,
    RATE_LIMIT_PER_MIN: '100000',
    LOG_LEVEL: 'warn',
    ...settings,
  }),
});

// Playwright's own Chromium is used unless this points at another Chromium-based build, for machines that cannot
// download the bundled browser. (An installed Google Chrome is not a substitute: Chrome 157 headless quits on its own
// after 30 seconds on some machines, which would fail tests at random.)
const executablePath = process.env['E2E_BROWSER_EXECUTABLE'];

const GENERIC_SPECS = [
  'smoke',
  'csp',
  'network',
  'aliases',
  'secrets',
  'favorites',
  'unicode',
  'layout',
  'i18n',
  'regex',
  'svgPlaceholder',
  'qr',
  'markdown',
  'metaTags',
  'richText',
  'pdfSignature',
].map((name) => `**/specs/${name}.spec.ts`);

export default defineConfig<SiteOptions>({
  testDir: '.',
  outputDir: 'test-results',
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  // Never retry: a test that needs a second attempt is a flaky test and has to be fixed.
  retries: 0,
  // Two workers keep the two servers and their worker-thread pools from starving each other (the performance
  // guards measure responsiveness).
  workers: 2,
  fullyParallel: false,
  forbidOnly: Boolean(process.env['CI']),
  globalTeardown: './global-teardown.ts',
  expect: { timeout: 10_000 },
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  projects: [
    {
      name: 'root',
      testMatch: [...GENERIC_SPECS, '**/specs/{dns,api,performance}.spec.ts'],
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://${HOST}:${String(PORTS.root)}`,
        basePath: '',
        siteKind: 'root',
      },
    },
    {
      name: 'subpath',
      testMatch: [...GENERIC_SPECS, '**/specs/basepath.spec.ts'],
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://${HOST}:${String(PORTS.subpath)}`,
        basePath: SUBPATH_BASE,
        siteKind: 'subpath',
      },
    },
    {
      // Chromium's fake camera answers the permission request by itself and films a test pattern; the flags are set
      // for this project only, so no other page can open a camera.
      name: 'camera',
      testMatch: ['**/specs/camera.spec.ts'],
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://${HOST}:${String(PORTS.root)}`,
        basePath: '',
        siteKind: 'root',
        launchOptions: {
          ...(executablePath ? { executablePath } : {}),
          args: [...FAKE_CAMERA_ARGS],
        },
      },
    },
    {
      // The same fake camera, with the permission request answered "deny".
      name: 'camera-denied',
      testMatch: ['**/specs/camera.spec.ts'],
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://${HOST}:${String(PORTS.root)}`,
        basePath: '',
        siteKind: 'root',
        launchOptions: {
          ...(executablePath ? { executablePath } : {}),
          args: ['--use-fake-ui-for-media-stream=deny', '--use-fake-device-for-media-stream'],
        },
      },
    },
    {
      name: 'static',
      testMatch: ['**/specs/aliases.spec.ts', '**/specs/static.spec.ts', '**/specs/fixture.spec.ts'],
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://${HOST}:${String(PORTS.static)}`,
        basePath: '',
        siteKind: 'static',
      },
    },
  ],
  webServer: [
    {
      command: 'node support/dnsStub.ts',
      cwd: import.meta.dirname,
      port: PORTS.dns,
      reuseExistingServer: false,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
      timeout: 15_000,
    },
    toolyServer(PORTS.root, {
      BASE_PATH: '',
      SERVER_TOOLS: 'true',
      API_ENABLED: 'true',
      API_AUTH: 'none',
      DNS_SERVERS: `${HOST}:${String(PORTS.dns)}`,
    }),
    // Everything else stays at its default: server tools and the API are off here.
    toolyServer(PORTS.subpath, { BASE_PATH: SUBPATH_BASE }),
    {
      command: 'node support/buildStatic.ts && node support/staticServer.ts',
      cwd: import.meta.dirname,
      url: `http://${HOST}:${String(PORTS.static)}/`,
      reuseExistingServer: false,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
      timeout: 240_000,
    },
  ],
});
