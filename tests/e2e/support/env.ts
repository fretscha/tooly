import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HOST = '127.0.0.1';

/** Fixed ports in the 43xx range; a busy port makes the run fail fast instead of testing someone else's server. */
export const PORTS = { root: 4310, subpath: 4311, static: 4312, dns: 4313 } as const;

export const SUBPATH_BASE = '/tools';

/**
 * Chromium's fake camera: the first flag answers the permission request with "allow" (or with "deny" when written
 * `=deny`), the second films a test pattern instead of opening a real device.
 */
export const FAKE_CAMERA_ARGS = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'];

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const WEB_DIST = join(REPO_ROOT, 'apps', 'web', 'dist');
export const SERVER_ENTRY = join(REPO_ROOT, 'apps', 'server', 'src', 'main.ts');

/**
 * The static-host build lives in a fresh temporary directory outside the repository, so a failed run cannot leave
 * files in the working tree and two runs cannot share a stale build. The path travels in the environment: Playwright
 * loads the config in the main process and in every worker, and the build, the server and the teardown inherit it.
 */
export function ensureStaticDist(): string {
  const existing = process.env['E2E_STATIC_DIST'];
  if (existing) return existing;
  const created = mkdtempSync(join(tmpdir(), 'tooly-e2e-static-'));
  process.env['E2E_STATIC_DIST'] = created;
  return created;
}

export function staticDist(): string {
  const path = process.env['E2E_STATIC_DIST'];
  if (!path) throw new Error('[e2e] E2E_STATIC_DIST is not set; the static host directory is created by the config');
  return path;
}
