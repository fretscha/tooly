import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HOST = '127.0.0.1';

/** Fixed ports in the 43xx range; a busy port makes the run fail fast instead of testing someone else's server. */
export const PORTS = { root: 4310, subpath: 4311, static: 4312, dns: 4313 } as const;

export const SUBPATH_BASE = '/tools';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const WEB_DIST = join(REPO_ROOT, 'apps', 'web', 'dist');
export const SERVER_ENTRY = join(REPO_ROOT, 'apps', 'server', 'src', 'main.ts');

/**
 * The static-host build lives outside the repository so a failed run cannot leave files in the working tree.
 * Always rebuilt: it takes seconds and a stale copy could hide a regression.
 */
export const STATIC_DIST = join(tmpdir(), 'tooly-e2e-static-dist');
