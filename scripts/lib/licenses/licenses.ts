// Build-time only (imported by the server's tsdown.config.ts and the web's notices.ts, never bundled). Erasable
// TypeScript, Node built-ins only.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type LicenseElection } from './licenseElections.ts';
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

function checkElection(e: LicenseElection): void {
  const label = `Licence election entry "${e.name}@${e.version}"`;
  if (!e.name || e.name.includes('*')) throw new Error(`${label} must name one package, without wildcards.`);
  if (!EXACT_VERSION.test(e.version)) throw new Error(`${label} must give one exact version, not a range.`);
  if (!e.declared.trim()) throw new Error(`${label} must give the exact declared licence string.`);
  if (!isAllowedLicense(e.takenUnder) || /\s/.test(e.takenUnder))
    throw new Error(`${label} must be taken under one allowed licence, not "${e.takenUnder}".`);
  // The file is read from inside the package: a path that leaves it could read anything on the build machine.
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(e.file) || e.file.includes('..'))
    throw new Error(`${label} must name a file directly inside the package.`);
  if (!e.reason.trim()) throw new Error(`${label} needs a reason.`);
}

/** Reads a file of an installed package; null when it is missing. Supplied by the build, so this module stays pure. */
export type PackageFileReader = (name: string, version: string, file: string) => string | null;

function checkStaleElections(packages: BundledPackage[], elections: readonly LicenseElection[]): void {
  for (const e of elections) {
    const same = packages.filter((p) => p.name === e.name);
    const label = `Stale licence election entry "${e.name}@${e.version}"`;
    if (same.length === 0) throw new Error(`${label}: the package is not bundled any more.`);
    if (!same.some((p) => p.version === e.version))
      throw new Error(`${label}: the bundled version is ${same.map((p) => p.version).join(', ')}.`);
  }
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
  elections: readonly LicenseElection[] = [],
  readPackageFile: PackageFileReader = () => null,
  /** The first line: what the file covers. The server's notice keeps the default. */
  title = 'Third-party software contained in this image.',
): string {
  if (packages.length === 0)
    throw new Error('The bundler reported no third-party packages; the licence file would be empty.');
  fallbacks.forEach(checkEntry);
  checkStale(packages, fallbacks);
  elections.forEach(checkElection);
  checkStaleElections(packages, elections);
  const sections: string[] = [];
  for (const p of [...packages].sort((a, b) => a.name.localeCompare(b.name))) {
    const label = `${p.name}@${p.version}`;
    if (!p.license) throw new Error(`${label} declares no licence.`);
    const election = elections.find((e) => e.name === p.name && e.version === p.version && e.declared === p.license);
    if (!election && !isAllowedLicense(p.license))
      throw new Error(`${label} has the licence "${p.license}", which is not allowed.`);
    let text = p.licenseText?.trim();
    let note = '';
    let heading = p.license;
    if (election) {
      // The text of the licence the project takes it under, not whatever file the bundler happened to pick up.
      text = readPackageFile(p.name, p.version, election.file)?.trim();
      if (!text) throw new Error(`${label}: ${election.file} is missing or empty, so the licence cannot be carried.`);
      heading = `${p.license}, taken under ${election.takenUnder}`;
      note = `Note: the package declares "${p.license}"; tooly takes it under ${election.takenUnder} (the text of ${election.file}). ${election.reason}\n\n`;
    }
    if (!text) {
      const fallback = fallbacks.find((e) => e.name === p.name && e.version === p.version && e.license === p.license);
      if (!fallback) throw new Error(`${label} ships no licence text.`);
      text = MIT_TEXT(fallback.copyright);
      note = `Note: this licence text was supplied by tooly because the package ships no licence text. ${fallback.reason}\n\n`;
    }
    const notice = p.noticeText?.trim() ? `\n\nNOTICE file:\n\n${p.noticeText.trim()}` : '';
    sections.push(`${RULE}\n${label} (${heading})\n${RULE}\n\n${note}${text}${notice}`);
  }
  for (const extra of extras) sections.push(`${RULE}\n${extra.title}\n${RULE}\n\n${extra.text.trim()}`);
  return `${title}\n\n${sections.join('\n\n')}\n`;
}

/**
 * The MAC lookup table is a committed extract of oui-data (packages/core/scripts/generate-oui.ts), so no module of the
 * package is bundled and no bundler sees it: its notice is a section of its own, with the licence file of the
 * installed package.
 */
export function ouiDataSection(packageDir: string): ExtraSection {
  const { version } = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8')) as { version: string };
  return {
    title: `oui-data (${version}) - the IEEE registry extract behind the MAC address lookup`,
    text: readFileSync(join(packageDir, 'LICENSE'), 'utf8'),
  };
}

/**
 * libphonenumber-js is MIT, but its numbering metadata is derived from Google's libphonenumber (Apache-2.0), and the
 * metadata is redistributed in the web build and the server bundle: the Apache text (section 4(a)) is given with it.
 * The package ships that text as LICENSE.Apache and no NOTICE file, so nothing else is added; the build fails when
 * the file is missing or empty rather than ship the data without its licence.
 */
export function libphonenumberMetadataSection(packageDir: string): ExtraSection {
  const { version } = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8')) as { version: string };
  const file = join(packageDir, 'LICENSE.Apache');
  const text = existsSync(file) ? readFileSync(file, 'utf8').trim() : '';
  if (text === '') throw new Error(`libphonenumber-js ${version}: LICENSE.Apache is missing or empty.`);
  return {
    title: `libphonenumber-js (${version}) - numbering metadata derived from Google libphonenumber (Apache-2.0)`,
    text: `The numbering metadata of libphonenumber-js derives from Google's libphonenumber and is distributed under the Apache License 2.0:\n\n${text}`,
  };
}
