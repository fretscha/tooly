// Run with `pnpm pins:check`. Node strips the types, so this file must stay erasable TypeScript.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { findInexactPins, findInexactWorkspaceSettings, type InexactPin } from './lib/exactPins.ts';
import { listManifestPaths, parseWorkspaceFile } from './lib/workspace.ts';

const root = new URL('../', import.meta.url).pathname;

try {
  const found: InexactPin[] = [];
  const workspaceText = readFileSync(join(root, 'pnpm-workspace.yaml'), 'utf8');
  const paths = listManifestPaths(root, parseWorkspaceFile(workspaceText).packages);
  for (const path of paths) {
    let manifest: Record<string, unknown>;
    try {
      manifest = JSON.parse(readFileSync(join(root, path), 'utf8')) as Record<string, unknown>;
    } catch (cause) {
      throw new Error(`Cannot read ${path} as JSON.`, { cause });
    }
    found.push(...findInexactPins(path, manifest));
  }
  found.push(...findInexactWorkspaceSettings('pnpm-workspace.yaml', parse(workspaceText) as Record<string, unknown>));
  for (const pin of found)
    console.error(`${pin.path}: ${pin.section}.${pin.name} is "${pin.specifier}", not an exact version.`);
  console.log(`${String(paths.length)} manifests checked, ${String(found.length)} inexact specifier(s).`);
  process.exitCode = found.length === 0 ? 0 : 1;
} catch (error) {
  console.error(`[pins] ${new Date().toISOString()} ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
