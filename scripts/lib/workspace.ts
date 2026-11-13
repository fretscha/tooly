// What the scripts need to know about the pnpm workspace: where its manifests are and which settings pin versions.
// Erasable TypeScript (run by Node).
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';

export class WorkspaceError extends Error {
  override name = 'WorkspaceError';
}

export interface WorkspaceFile {
  packages: string[];
  overrides?: Record<string, unknown>;
  catalog?: Record<string, unknown>;
  catalogs?: Record<string, Record<string, unknown>>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Parses pnpm-workspace.yaml. A file without a list of package globs is refused rather than read as "no packages". */
export function parseWorkspaceFile(text: string): WorkspaceFile {
  let document: unknown;
  try {
    document = parse(text);
  } catch (cause) {
    throw new WorkspaceError('pnpm-workspace.yaml is not valid YAML.', { cause });
  }
  if (!isRecord(document)) throw new WorkspaceError('pnpm-workspace.yaml is not a mapping.');
  const { packages, overrides, catalog, catalogs } = document;
  if (!Array.isArray(packages) || packages.length === 0 || !packages.every((p) => typeof p === 'string')) {
    throw new WorkspaceError('pnpm-workspace.yaml must list its package globs under "packages".');
  }
  return {
    packages: packages,
    ...(isRecord(overrides) ? { overrides } : {}),
    ...(isRecord(catalog) ? { catalog } : {}),
    ...(isRecord(catalogs) ? { catalogs: catalogs as Record<string, Record<string, unknown>> } : {}),
  };
}

/** The root manifest plus the manifest of every directory a glob names. Only `dir/*` and literal paths are understood. */
export function listManifestPaths(root: string, patterns: string[]): string[] {
  const paths = ['package.json'];
  for (const pattern of patterns) {
    if (
      pattern.startsWith('!') ||
      /\*\*|[?[\]{}]/.test(pattern) ||
      (pattern.indexOf('*') !== pattern.length - 1 && pattern.includes('*'))
    ) {
      throw new WorkspaceError(
        `The workspace glob "${pattern}" is not supported by the scripts; use "dir/*" or a plain path.`,
      );
    }
    const directories = pattern.endsWith('/*')
      ? readdirSync(join(root, pattern.slice(0, -2)), { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => `${pattern.slice(0, -2)}/${entry.name}`)
      : [pattern];
    for (const directory of directories) {
      const manifest = `${directory}/package.json`;
      if (existsSync(join(root, manifest))) paths.push(manifest);
    }
  }
  return paths;
}
