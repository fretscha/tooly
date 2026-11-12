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
const MAX_TOTAL_BYTES = 200 * 1024 * 1024;
const MAX_FILE_BYTES = 50 * 1024 * 1024;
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
export async function loadAssets(webRoot: string, basePath: string): Promise<Map<string, Asset>> {
  if (!(await exists(webRoot))) throw new Error(`web root ${webRoot} does not exist`);
  if (!(await exists(join(webRoot, 'index.html')))) throw new Error(`web root ${webRoot} has no index.html`);

  const assets = new Map<string, Asset>();
  let total = 0;
  for await (const { file, url } of walk(webRoot, '')) {
    const { size } = await lstat(file);
    if (size > MAX_FILE_BYTES) throw new Error(`web root file ${url} exceeds the 50 MB per-file limit`);
    total += size;
    if (total > MAX_TOTAL_BYTES) throw new Error(`web root ${webRoot} exceeds the 200 MB total limit`);

    let body: Uint8Array = await readFile(file);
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
