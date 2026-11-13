// Pure core of `pnpm licenses:check`; scripts/check-licenses.ts does the I/O. Erasable TypeScript (run by Node).
import * as v from 'valibot';
import { isAllowedLicense } from '../../apps/server/src/build/licensePolicy.ts';

export class LicenseCheckError extends Error {
  override name = 'LicenseCheckError';
}

// Unknown keys are an error, so a misspelt key cannot silently turn an exception into something it was not meant to be.
// A wildcard is allowed only as the end of a scoped name (`@scope/prefix-*`): on an unscoped name it could match
// packages nobody reviewed.
const ExceptionsSchema = v.array(
  v.strictObject({
    name: v.pipe(
      v.string(),
      v.regex(
        /^(?:@[a-z0-9][a-z0-9._-]*\/(?:[a-z0-9._-]+\*?|\*)|[a-z0-9][a-z0-9._-]*)$/,
        'must be an exact package name, or a scoped name that ends in "*"',
      ),
    ),
    license: v.pipe(v.string(), v.minLength(1)),
    reason: v.pipe(v.string(), v.trim(), v.minLength(1, 'must say why the exception is safe')),
  }),
);

/** Validates the parsed contents of scripts/license-exceptions.json. */
export function parseExceptions(value: unknown): LicenseException[] {
  const result = v.safeParse(ExceptionsSchema, value);
  if (!result.success) {
    const issue = result.issues[0];
    const where = (issue.path ?? []).map((p) => String(p.key)).join('.');
    throw new LicenseCheckError(`license-exceptions.json is invalid at "${where}": ${issue.message}`);
  }
  return result.output;
}

/** A reviewed, named exception to the allowlist. `name` is exact, or a prefix when it ends in `*`. */
export interface LicenseException {
  name: string;
  license: string;
  reason: string;
}

export interface Violation {
  name: string;
  version: string;
  license: string | null;
  problem: string;
}

export interface LicenseReport {
  exitCode: 0 | 1;
  packageCount: number;
  violations: Violation[];
  report: string;
}

interface ListedPackage {
  name: string;
  versions: string[];
}

function parseListing(raw: string): Map<string, ListedPackage[]> {
  let document: unknown;
  try {
    document = JSON.parse(raw);
  } catch (cause) {
    throw new LicenseCheckError(`pnpm printed output that is not JSON: ${raw.slice(0, 200)}`, { cause });
  }
  if (typeof document !== 'object' || document === null || Array.isArray(document)) {
    throw new LicenseCheckError('pnpm printed JSON that is not an object keyed by licence.');
  }
  const record = document as Record<string, unknown>;
  // pnpm reports failures (no lockfile, bad filter, registry trouble) as {"error": {...}} on stdout. Reading that as an
  // empty listing would let a broken check pass.
  const failure = record['error'];
  if (typeof failure === 'object' && failure !== null) {
    const { code, message } = failure as { code?: unknown; message?: unknown };
    throw new LicenseCheckError(`pnpm reported an error: ${String(code)}: ${String(message)}`);
  }
  const groups = new Map<string, ListedPackage[]>();
  for (const [license, entries] of Object.entries(record)) {
    if (!Array.isArray(entries)) throw new LicenseCheckError(`Licence group "${license}" is not a list.`);
    groups.set(
      license,
      entries.map((entry: unknown): ListedPackage => {
        const { name, versions } = (entry ?? {}) as { name?: unknown; versions?: unknown };
        if (typeof name !== 'string' || !Array.isArray(versions) || !versions.every((v) => typeof v === 'string')) {
          throw new LicenseCheckError(`Licence group "${license}" has an entry without a name and versions.`);
        }
        return { name, versions: versions };
      }),
    );
  }
  return groups;
}

function matches(exception: LicenseException, name: string, license: string): boolean {
  if (exception.license !== license) return false;
  return exception.name.endsWith('*') ? name.startsWith(exception.name.slice(0, -1)) : exception.name === name;
}

/** Names of every package in a `pnpm licenses list --json` document. Used to prove the listing covered a dependency. */
export function listedNames(raw: string): Set<string> {
  const names = new Set<string>();
  for (const entries of parseListing(raw).values()) for (const entry of entries) names.add(entry.name);
  return names;
}

export function checkLicenses(raw: string, options: { exceptions?: LicenseException[] } = {}): LicenseReport {
  const exceptions = options.exceptions ?? [];
  for (const exception of exceptions) {
    if (exception.reason.trim() === '') {
      throw new LicenseCheckError(`The licence exception for ${exception.name} (${exception.license}) has no reason.`);
    }
  }
  const groups = parseListing(raw);
  const violations: Violation[] = [];
  const excepted: string[] = [];
  let packageCount = 0;
  for (const [license, entries] of groups) {
    const declared = license.trim() === '' || license === 'Unknown' ? null : license;
    for (const entry of entries) {
      for (const version of entry.versions) {
        packageCount += 1;
        const label = `${entry.name}@${version}`;
        if (declared === null) {
          violations.push({ name: entry.name, version, license: null, problem: 'declares no licence' });
        } else if (isAllowedLicense(declared)) {
          continue;
        } else {
          const exception = exceptions.find((e) => matches(e, entry.name, declared));
          if (exception) excepted.push(`${label} (${declared}) excepted by "${exception.name}"`);
          else violations.push({ name: entry.name, version, license: declared, problem: 'licence is not allowed' });
        }
      }
    }
  }
  if (packageCount === 0) throw new LicenseCheckError('pnpm listed no packages, so nothing was checked.');

  const lines = [
    ...violations.map(
      (v) => `${v.name}@${v.version}: ${v.license === null ? 'no licence declared' : v.license} (${v.problem})`,
    ),
    ...excepted,
    `${String(packageCount)} package versions checked, ${String(violations.length)} violation(s), ${String(excepted.length)} excepted.`,
  ];
  return { exitCode: violations.length > 0 ? 1 : 0, packageCount, violations, report: lines.join('\n') };
}

interface ManifestDependencies {
  path: string;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

/**
 * pnpm's listing has been seen to skip workspace packages, which would let a dependency of @tooly/core go unchecked.
 * Every production dependency that is not a workspace link must therefore appear in the listing.
 */
export function findUncoveredDependencies(
  manifests: ManifestDependencies[],
  covered: Set<string>,
): { path: string; name: string }[] {
  return manifests.flatMap((m) =>
    Object.entries({ ...m.dependencies, ...m.optionalDependencies })
      .filter(([name, spec]) => !spec.startsWith('workspace:') && !covered.has(name))
      .map(([name]) => ({ path: m.path, name })),
  );
}

/** The vendored Scalar bundle is not an installed package, so pnpm cannot see it: check its record directly. */
export function checkVendoredLicense(input: { licenseText: string | null; vendored: unknown }): string[] {
  const problems: string[] = [];
  if (input.licenseText === null) problems.push('apps/server/vendor/scalar/LICENSE is missing.');
  else if (input.licenseText.trim() === '') problems.push('apps/server/vendor/scalar/LICENSE is empty.');
  if (typeof input.vendored !== 'object' || input.vendored === null) {
    problems.push('apps/server/vendor/scalar/VENDORED.json is missing or not an object.');
    return problems;
  }
  const { license } = input.vendored as { license?: unknown };
  if (typeof license !== 'string' || license === '') problems.push('VENDORED.json declares no licence.');
  else if (!isAllowedLicense(license))
    problems.push(`VENDORED.json declares the licence "${license}", which is not allowed.`);
  return problems;
}
