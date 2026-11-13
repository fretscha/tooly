// Pure core of `pnpm pins:check`; scripts/check-exact-pins.ts does the I/O. Erasable TypeScript (run by Node).

export interface InexactPin {
  path: string;
  section: string;
  name: string;
  specifier: string;
}

// A version, nothing else: no range operator, no wildcard, no dist-tag. Pre-release and build metadata are fine.
const EXACT = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

/**
 * A range lets `pnpm install` without a lockfile (or a lockfile refresh) pick a version nobody reviewed, so only an
 * exact version, a workspace link (`workspace:*`) or an `npm:` alias to an exact version is accepted.
 */
export function isExactSpecifier(specifier: string): boolean {
  if (specifier === 'workspace:*') return true;
  if (specifier.startsWith('npm:')) {
    // The version follows the last `@`, which is not the one that starts a scope.
    const at = specifier.lastIndexOf('@');
    return at > 4 && EXACT.test(specifier.slice(at + 1));
  }
  return EXACT.test(specifier);
}

const SECTIONS = ['dependencies', 'devDependencies', 'optionalDependencies'] as const;

function collect(path: string, section: string, entries: unknown, found: InexactPin[]): void {
  if (typeof entries !== 'object' || entries === null) return;
  for (const [name, specifier] of Object.entries(entries as Record<string, unknown>)) {
    if (typeof specifier !== 'string' || !isExactSpecifier(specifier)) {
      found.push({ path, section, name, specifier: String(specifier) });
    }
  }
}

/** peerDependencies are left out: they state what a consumer may bring, and none of ours is installed from them. */
export function findInexactPins(path: string, manifest: Record<string, unknown>): InexactPin[] {
  const found: InexactPin[] = [];
  for (const section of SECTIONS) collect(path, section, manifest[section], found);
  const pnpm = manifest['pnpm'];
  if (typeof pnpm === 'object' && pnpm !== null) {
    collect(path, 'pnpm.overrides', (pnpm as Record<string, unknown>)['overrides'], found);
  }
  collect(path, 'overrides', manifest['overrides'], found);
  return found;
}

/** `overrides` and catalogs in pnpm-workspace.yaml decide what gets installed just like a manifest does. */
export function findInexactWorkspaceSettings(path: string, workspace: Record<string, unknown>): InexactPin[] {
  const found: InexactPin[] = [];
  collect(path, 'overrides', workspace['overrides'], found);
  collect(path, 'catalog', workspace['catalog'], found);
  const catalogs = workspace['catalogs'];
  if (typeof catalogs === 'object' && catalogs !== null) {
    for (const [name, entries] of Object.entries(catalogs as Record<string, unknown>)) {
      collect(path, `catalogs.${name}`, entries, found);
    }
  }
  return found;
}
