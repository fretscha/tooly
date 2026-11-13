// Pure helpers of scripts/vendor-scalar.ts, split out so they can be tested. Erasable TypeScript (run by Node).

/** The licence the vendored package declares in its own package.json; VENDORED.json records it for the licence check. */
export function declaredLicense(packageJson: Buffer | undefined, spec: string): string {
  if (packageJson === undefined)
    throw new Error(`${spec}: package.json is missing from the tarball, so no licence is declared.`);
  let manifest: { license?: unknown };
  try {
    manifest = JSON.parse(packageJson.toString('utf8')) as { license?: unknown };
  } catch (cause) {
    throw new Error(`${spec}: package.json is not valid JSON, so no licence is declared.`, { cause });
  }
  if (typeof manifest.license !== 'string' || manifest.license.trim() === '') {
    throw new Error(`${spec}: package.json declares no licence.`);
  }
  return manifest.license;
}
