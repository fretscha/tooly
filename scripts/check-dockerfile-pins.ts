// Run with `pnpm dockerfile:check [path]`. Node strips the types, so this file must stay erasable TypeScript.
import { readFileSync } from 'node:fs';
import { findUnpinnedImages } from './lib/dockerfilePins.ts';

const path = process.argv[2] ?? new URL('../docker/Dockerfile', import.meta.url).pathname;

try {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (cause) {
    throw new Error(`Cannot read ${path}.`, { cause });
  }
  const found = findUnpinnedImages(text);
  for (const image of found) console.error(`${path}:${String(image.line)}: ${image.problem} (${image.reference})`);
  console.log(`${path}: ${String(found.length)} unpinned image reference(s).`);
  process.exitCode = found.length === 0 ? 0 : 1;
} catch (error) {
  console.error(`[dockerfile] ${new Date().toISOString()} ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
