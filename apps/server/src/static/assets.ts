import { createHash } from 'node:crypto';
import { lstat, readdir, readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import mime from 'mime-types';
import type { Config } from '../config.ts';

export const BASE_PLACEHOLDER = '/__TOOLY_BASE__';

export interface Asset {
  body: Uint8Array;
  contentType: string;
  etag: string;
  immutable: boolean;
}

// Guards against a WEB_ROOT that points at a huge directory: the whole build is held in memory.
export const MAX_TOTAL_BYTES = 200 * 1024 * 1024; // 200 MiB
export const MAX_FILE_BYTES = 50 * 1024 * 1024; // 50 MiB
const SUBSTITUTED_EXTENSIONS = new Set([
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.json',
  '.webmanifest',
  '.xml',
  '.txt',
  '.svg',
]);
// Top-level directories owned by the API groups; a build file there must never shadow a (possibly unknown) API path.
const RESERVED_DIRECTORIES = new Set(['api', 'internal']);
const IMMUTABLE_PREFIX = '/_astro/';

function substituteBase(text: string, basePath: string): string {
  if (basePath !== '') return text.replaceAll(BASE_PLACEHOLDER, basePath);
  // An empty base must not leave "" behind: "/__TOOLY_BASE__/x" becomes "/x" and a bare href becomes "/".
  return text.replaceAll(`${BASE_PLACEHOLDER}/`, '/').replaceAll(BASE_PLACEHOLDER, '/');
}

function contentTypeFor(path: string): string {
  const type = mime.lookup(path);
  if (type === false) return 'application/octet-stream';
  return mime.contentType(type) || 'application/octet-stream';
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch {
    return false;
  }
}

async function* walk(dir: string, prefix: string): AsyncGenerator<{ file: string; url: string }> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    // Dotfiles are never part of a build; symlinks could expose files outside the web root.
    if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
    const file = join(dir, entry.name);
    const url = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) yield* walk(file, url);
    else if (entry.isFile()) yield { file, url };
  }
}

/** Reads the whole build once; the container filesystem is read-only, so nothing is written back. */
export interface LoadLimits {
  maxTotalBytes?: number;
  maxFileBytes?: number;
  /** Called once with the number of files skipped under the reserved top-level api/ and internal/ directories. */
  onReservedIgnored?: (count: number) => void;
}

export async function loadAssets(
  webRoot: string,
  basePath: string,
  limits: LoadLimits = {},
): Promise<Map<string, Asset>> {
  const maxTotal = limits.maxTotalBytes ?? MAX_TOTAL_BYTES;
  const maxFile = limits.maxFileBytes ?? MAX_FILE_BYTES;
  if (!(await exists(webRoot))) throw new Error(`web root ${webRoot} does not exist`);
  if (!(await exists(join(webRoot, 'index.html')))) throw new Error(`web root ${webRoot} has no index.html`);

  const assets = new Map<string, Asset>();
  let total = 0;
  let ignored = 0;
  for await (const { file, url } of walk(webRoot, '')) {
    if (RESERVED_DIRECTORIES.has(url.split('/')[1] ?? '') && url.split('/').length > 2) {
      ignored += 1;
      continue;
    }
    const { size } = await lstat(file);
    if (size > maxFile)
      throw new Error(
        `web root file ${url} exceeds the per-file limit of ${String(maxFile)} bytes (50 MiB by default)`,
      );
    total += size;
    if (total > maxTotal)
      throw new Error(`web root ${webRoot} exceeds the total limit of ${String(maxTotal)} bytes (200 MiB by default)`);

    let body: Uint8Array = await readFile(file);
    // NOTE(web): substitution changes bytes after the build, so the web build must not put the placeholder inside
    // content covered by a CSP hash or an SRI integrity attribute; those hashes would no longer match.
    if (SUBSTITUTED_EXTENSIONS.has(extname(url).toLowerCase())) {
      body = Buffer.from(substituteBase(Buffer.from(body).toString('utf8'), basePath), 'utf8');
    }
    assets.set(url, {
      body,
      contentType: contentTypeFor(url),
      etag: `"${createHash('sha256').update(body).digest('hex').slice(0, 32)}"`,
      immutable: url.startsWith(IMMUTABLE_PREFIX),
    });
  }
  if (ignored > 0) limits.onReservedIgnored?.(ignored);
  if (!assets.has('/index.html')) throw new Error(`web root ${webRoot} has no index.html`);
  return assets;
}

/** Explicit field list: the public file must never grow just because Config does. */
export function publicConfig(config: Config): {
  basePath: string;
  serverTools: boolean;
  apiEnabled: boolean;
  toolsDisabled: string[];
  customLinks: Config['customLinks'];
  defaultLocale: string;
} {
  return {
    basePath: config.basePath,
    serverTools: config.serverTools,
    apiEnabled: config.apiEnabled,
    toolsDisabled: config.toolsDisabled,
    customLinks: config.customLinks,
    defaultLocale: config.defaultLocale,
  };
}
