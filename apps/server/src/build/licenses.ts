// Build-time only (imported by tsdown.config.ts, never bundled). Erasable TypeScript, Node built-ins only.

export interface BundledPackage {
  name: string;
  version: string;
  license: string | null;
  licenseText: string | null;
}

export interface ExtraSection {
  title: string;
  text: string;
}

const ALLOWED = new Set([
  'MIT',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Apache-2.0',
  '0BSD',
  'CC0-1.0',
  'BlueOak-1.0.0',
  'Unlicense',
]);

/** SPDX expressions: `A OR B` passes when one side does, `A AND B` only when both do. Anything else is refused. */
export function isAllowedLicense(expression: string): boolean {
  const stripped = expression.replace(/[()]/g, ' ').trim();
  if (stripped === '') return false;
  return stripped
    .split(/\s+OR\s+/)
    .some((alternative) => alternative.split(/\s+AND\s+/).every((id) => ALLOWED.has(id.trim())));
}

const RULE = '-'.repeat(78);

/**
 * The text comes from what the bundler inlined, so it cannot drift from dist/. A package that is not clearly under an
 * allowed licence, or that ships no licence text, fails the build by name rather than shipping unattributed.
 */
export function renderLicenseFile(packages: BundledPackage[], extras: ExtraSection[]): string {
  if (packages.length === 0)
    throw new Error('The bundler reported no third-party packages; the licence file would be empty.');
  const sections: string[] = [];
  for (const p of [...packages].sort((a, b) => a.name.localeCompare(b.name))) {
    const label = `${p.name}@${p.version}`;
    if (!p.license) throw new Error(`${label} declares no licence.`);
    if (!isAllowedLicense(p.license)) throw new Error(`${label} has the licence "${p.license}", which is not allowed.`);
    if (!p.licenseText?.trim()) throw new Error(`${label} ships no licence text.`);
    sections.push(`${RULE}\n${label} (${p.license})\n${RULE}\n\n${p.licenseText.trim()}`);
  }
  for (const extra of extras) sections.push(`${RULE}\n${extra.title}\n${RULE}\n\n${extra.text.trim()}`);
  return `Third-party software contained in this image.\n\n${sections.join('\n\n')}\n`;
}
