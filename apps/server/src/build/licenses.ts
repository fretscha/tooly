// Build-time only (imported by tsdown.config.ts, never bundled). Erasable TypeScript, Node built-ins only.

import { LICENSE_FALLBACKS, MIT_TEXT, type LicenseFallback } from './licenseFallbacks.ts';
import { isAllowedLicense } from './licensePolicy.ts';

// Re-exported so existing importers keep one place to ask; the rules themselves live in licensePolicy.ts.
export { isAllowedLicense };

export interface BundledPackage {
  name: string;
  version: string;
  license: string | null;
  licenseText: string | null;
  /** The package's NOTICE file, passed on whatever the licence (Apache-2.0 section 4(d) requires it for those). */
  noticeText?: string | null;
}

export interface ExtraSection {
  title: string;
  text: string;
}

const RULE = '-'.repeat(78);

const EXACT_VERSION = /^\d+\.\d+\.\d+$/;

function checkEntry(e: LicenseFallback): void {
  const label = `Licence fallback entry "${e.name}@${e.version}"`;
  if (!e.name || e.name.includes('*')) throw new Error(`${label} must name one package, without wildcards.`);
  if (!EXACT_VERSION.test(e.version)) throw new Error(`${label} must give one exact version, not a range.`);
  // MIT is the only text this file can supply, so another allowed licence would be given the wrong terms.
  if ((e.license as string) !== 'MIT') throw new Error(`${label} must name the licence "MIT", not "${e.license}".`);
  if (!e.copyright.trim() || !e.reason.trim()) throw new Error(`${label} needs a copyright line and a reason.`);
}

/** An entry that no longer describes what is bundled must be reviewed, so it fails the build by name. */
function checkStale(packages: BundledPackage[], fallbacks: readonly LicenseFallback[]): void {
  for (const e of fallbacks) {
    const same = packages.filter((p) => p.name === e.name);
    const label = `Stale licence fallback entry "${e.name}@${e.version}"`;
    if (same.length === 0) throw new Error(`${label}: the package is not bundled any more.`);
    const exact = same.find((p) => p.version === e.version);
    if (!exact) throw new Error(`${label}: the bundled version is ${same.map((p) => p.version).join(', ')}.`);
    if (exact.licenseText?.trim()) throw new Error(`${label}: the package now ships its own licence text.`);
  }
}

/**
 * The text comes from what the bundler inlined, so it cannot drift from dist/. A package that is not clearly under an
 * allowed licence, or that ships no licence text, fails the build by name rather than shipping unattributed. The one
 * exception is a reviewed fallback entry (licenseFallbacks.ts): exact name and version, the same declared licence, and
 * only while the package really ships nothing. The section then says that tooly supplied the text.
 */
export function renderLicenseFile(
  packages: BundledPackage[],
  extras: ExtraSection[],
  fallbacks: readonly LicenseFallback[] = LICENSE_FALLBACKS,
): string {
  if (packages.length === 0)
    throw new Error('The bundler reported no third-party packages; the licence file would be empty.');
  fallbacks.forEach(checkEntry);
  checkStale(packages, fallbacks);
  const sections: string[] = [];
  for (const p of [...packages].sort((a, b) => a.name.localeCompare(b.name))) {
    const label = `${p.name}@${p.version}`;
    if (!p.license) throw new Error(`${label} declares no licence.`);
    if (!isAllowedLicense(p.license)) throw new Error(`${label} has the licence "${p.license}", which is not allowed.`);
    let text = p.licenseText?.trim();
    let note = '';
    if (!text) {
      const fallback = fallbacks.find((e) => e.name === p.name && e.version === p.version && e.license === p.license);
      if (!fallback) throw new Error(`${label} ships no licence text.`);
      text = MIT_TEXT(fallback.copyright);
      note = `Note: this licence text was supplied by tooly because the package ships no licence text. ${fallback.reason}\n\n`;
    }
    const notice = p.noticeText?.trim() ? `\n\nNOTICE file:\n\n${p.noticeText.trim()}` : '';
    sections.push(`${RULE}\n${label} (${p.license})\n${RULE}\n\n${note}${text}${notice}`);
  }
  for (const extra of extras) sections.push(`${RULE}\n${extra.title}\n${RULE}\n\n${extra.text.trim()}`);
  return `Third-party software contained in this image.\n\n${sections.join('\n\n')}\n`;
}
