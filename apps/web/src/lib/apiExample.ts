import type { ModeSpec, ToolSpec } from '@tooly/tools/contract';
import { BASE } from './config.ts';

/** POSIX single quoting: nothing inside '…' is expanded; a ' closes, adds an escaped quote and reopens. */
export function shellQuote(text: string): string {
  return `'${text.replaceAll("'", "'\\''")}'`;
}

const AUTH_HEADER = "-H 'authorization: Bearer <YOUR_TOKEN>'";
const DOWNLOAD_NAME = 'decoded.bin';

function isScalar(value: unknown): value is string | number | boolean {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

/**
 * A curl command for the public API, built ONLY from the manifest's `example`: live input (keys, tokens, file
 * contents) can never end up in text that is meant to be copied around.
 */
export function apiExample(
  tool: Pick<ToolSpec, 'slug'>,
  mode: Pick<ModeSpec, 'id' | 'example' | 'binary'>,
  origin: string,
): string {
  let endpoint = `${origin}${BASE}/api/v1/${tool.slug}/${mode.id}`;
  const example = (typeof mode.example === 'object' && mode.example !== null ? mode.example : {}) as Record<
    string,
    unknown
  >;
  const parts: string[] = [];
  const binaryField = mode.binary?.input;
  if (binaryField === undefined) {
    parts.push("-H 'content-type: application/json'", AUTH_HEADER, `--data ${shellQuote(JSON.stringify(example))}`);
  } else {
    // The server reads the other fields of a raw-body upload from the query string.
    const query = new URLSearchParams();
    for (const [name, value] of Object.entries(example))
      if (name !== binaryField && isScalar(value)) query.set(name, String(value));
    if (query.size > 0) endpoint += `?${query.toString()}`;
    parts.push("-H 'content-type: application/octet-stream'", AUTH_HEADER, '--data-binary @file');
  }
  if (mode.binary?.output) parts.push(`--output ${DOWNLOAD_NAME}`);
  return [`curl -X POST ${shellQuote(endpoint)}`, ...parts].join(' \\\n  ');
}
