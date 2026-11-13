// Run with `pnpm pins:check`. Node strips the types, so this file must stay erasable TypeScript.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { findInexactPins, type InexactPin } from './lib/exactPins.ts';

const root = new URL('../', import.meta.url).pathname;

function manifestPaths(): string[] {
  const paths = ['package.json'];
  // Same globs as pnpm-workspace.yaml.
  for (const group of ['packages', 'apps', 'tests']) {
    for (const entry of readdirSync(join(root, group), { withFileTypes: true })) {
      const path = `${group}/${entry.name}/package.json`;
      if (entry.isDirectory() && existsSync(join(root, path))) paths.push(path);
    }
  }
  return paths;
}

try {
  const found: InexactPin[] = [];
  const paths = manifestPaths();
  for (const path of paths) {
    let manifest: Record<string, unknown>;
    try {
      manifest = JSON.parse(readFileSync(join(root, path), 'utf8')) as Record<string, unknown>;
    } catch (cause) {
      throw new Error(`Cannot read ${path} as JSON.`, { cause });
    }
    found.push(...findInexactPins(path, manifest));
  }
  for (const pin of found)
    console.error(`${pin.path}: ${pin.section}.${pin.name} is "${pin.specifier}", not an exact version.`);
  console.log(`${String(paths.length)} manifests checked, ${String(found.length)} inexact specifier(s).`);
  process.exitCode = found.length === 0 ? 0 : 1;
} catch (error) {
  console.error(`[pins] ${new Date().toISOString()} ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
