// Node strips the types: keep this file erasable and Node-built-ins only. It runs inside the image build, where the
// package list comes from `pnpm licenses list --prod --json` (which walks the whole transitive closure) and this file
// only adds the licence texts that pnpm does not print.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface LicensedPackage {
  name: string;
  versions: string[];
  paths: string[];
  license: string;
}

/** The shape of `pnpm licenses list --json`: packages grouped by their declared licence. */
export type LicenseReport = Record<string, LicensedPackage[]>;

export interface RenderOptions {
  /** Packages that declare a licence but ship no text; reviewed by hand, never silently skipped. */
  allowMissingText?: string[];
  /** Exact names, or a prefix ending in `*`: packages in the report that are build tooling and not shipped. */
  exclude?: string[];
}

const LICENSE_FILE = /^(licen[cs]e|copying|notice)(\.[a-z]+)?$/i;
const OWN_SCOPE = '@tooly/';
const RULE = '-'.repeat(78);

function licenseTexts(directory: string): string[] {
  const names = readdirSync(directory).filter((n) => LICENSE_FILE.test(n));
  return names.sort().map((n) => readFileSync(join(directory, n), 'utf8').trim());
}

function isExcluded(name: string, patterns: string[]): boolean {
  return patterns.some((p) => (p.endsWith('*') ? name.startsWith(p.slice(0, -1)) : name === p));
}

export function renderThirdPartyLicenses(report: LicenseReport, options: RenderOptions = {}): string {
  const groups = Object.values(report);
  if (!groups.every(Array.isArray)) {
    // pnpm prints its errors as JSON on stdout, so a failed `pnpm licenses` must not become an empty licence file.
    throw new Error(`Input is not a licence report: ${JSON.stringify(report).slice(0, 300)}`);
  }
  const entries = groups
    .flat()
    .filter((p) => !p.name.startsWith(OWN_SCOPE) && !isExcluded(p.name, options.exclude ?? []))
    .sort((a, b) => a.name.localeCompare(b.name));

  const sections: string[] = [];
  for (const pkg of entries) {
    for (const [index, path] of pkg.paths.entries()) {
      const version = pkg.versions[index] ?? pkg.versions[0] ?? 'unknown';
      const heading = `${pkg.name}@${version} (${pkg.license})`;
      let texts: string[];
      try {
        texts = licenseTexts(path);
      } catch (error) {
        throw new Error(`Cannot read the licence files of ${heading} at ${path}: ${String(error)}`, { cause: error });
      }
      if (texts.length === 0) {
        if (!options.allowMissingText?.includes(pkg.name)) {
          throw new Error(
            `${heading} at ${path} has no licence file; review it and add it to allowMissingText if its declared licence is acceptable`,
          );
        }
        texts = [`(no licence file is shipped with this package; declared licence: ${pkg.license})`];
      }
      sections.push([RULE, heading, RULE, ...texts].join('\n\n'));
    }
  }
  return `Third-party software bundled into or shipped with this image.\n\n${sections.join('\n\n')}\n`;
}

/** CLI: `pnpm licenses list --prod --json | node scripts/lib/thirdPartyLicenses.ts [exclude...] > out.txt` */
async function main(): Promise<void> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  let report: LicenseReport;
  try {
    report = JSON.parse(Buffer.concat(chunks).toString('utf8')) as LicenseReport;
  } catch (error) {
    throw new Error('stdin is not the JSON output of `pnpm licenses list --json`', { cause: error });
  }
  const exclude = process.argv.slice(2);
  process.stdout.write(renderThirdPartyLicenses(report, { exclude }));
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    console.error(`[licenses] ${new Date().toISOString()} ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
