// Run with `pnpm licenses:check`. Node strips the types, so this file must stay erasable TypeScript.
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import {
  LicenseCheckError,
  checkLicenses,
  checkVendoredLicense,
  findUncoveredDependencies,
  listedNames,
  type LicenseException,
} from './lib/licenseCheck.ts';

const root = new URL('../', import.meta.url).pathname;
const run = promisify(execFile);

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (cause) {
    throw new LicenseCheckError(`Cannot read ${path} as JSON.`, { cause });
  }
}

/** Root plus every `packages/*`, `apps/*` and `tests/*` workspace, matching pnpm-workspace.yaml. */
function workspaceManifests(): { path: string; dependencies?: Record<string, string> }[] {
  const manifests = [{ path: 'package.json', ...(readJson(join(root, 'package.json')) as object) }];
  for (const group of ['packages', 'apps', 'tests']) {
    for (const entry of readdirSync(join(root, group), { withFileTypes: true })) {
      const path = `${group}/${entry.name}/package.json`;
      if (entry.isDirectory() && existsSync(join(root, path)))
        manifests.push({ path, ...(readJson(join(root, path)) as object) });
    }
  }
  return manifests;
}

async function pnpmListing(): Promise<string> {
  try {
    const { stdout } = await run('pnpm', ['licenses', 'list', '--json', '--prod'], {
      cwd: root,
      maxBuffer: 64 * 1024 * 1024,
    });
    return stdout;
  } catch (cause) {
    // pnpm exits non-zero for its own errors but still prints the JSON error document; let the parser name it.
    const stdout = (cause as { stdout?: unknown }).stdout;
    if (typeof stdout === 'string' && stdout.trim() !== '') return stdout;
    throw new LicenseCheckError(
      '`pnpm licenses list` failed without output; is pnpm installed and the lockfile present?',
      { cause },
    );
  }
}

async function main(): Promise<number> {
  const exceptions = readJson(join(root, 'scripts', 'license-exceptions.json')) as LicenseException[];
  const raw = await pnpmListing();
  const result = checkLicenses(raw, { exceptions });
  console.log(result.report);

  const uncovered = findUncoveredDependencies(workspaceManifests(), listedNames(raw));
  for (const { path, name } of uncovered) {
    console.error(`${path}: production dependency ${name} is not in pnpm's licence listing, so it was not checked.`);
  }

  const vendorDir = join(root, 'apps', 'server', 'vendor', 'scalar');
  const licenseFile = join(vendorDir, 'LICENSE');
  const vendorProblems = checkVendoredLicense({
    licenseText: existsSync(licenseFile) ? readFileSync(licenseFile, 'utf8') : null,
    vendored: existsSync(join(vendorDir, 'VENDORED.json')) ? readJson(join(vendorDir, 'VENDORED.json')) : null,
  });
  for (const problem of vendorProblems) console.error(problem);

  return result.exitCode === 0 && uncovered.length === 0 && vendorProblems.length === 0 ? 0 : 1;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(`[licenses] ${new Date().toISOString()} ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
