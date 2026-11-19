// Build-time only. Erasable TypeScript, no imports.

/**
 * Packages whose declared licence is not an SPDX expression the policy understands, but that the project owner has
 * approved taking under one allowed licence. An entry matches one package, one exact version and one exact declared
 * string; the notice then carries the text of the named file inside the installed package. No wildcards, no version
 * ranges, and the SPDX parser itself stays strict: anything else with an unreadable declaration still fails the build.
 */
export interface LicenseElection {
  name: string;
  /** Exact version; it must be the one the lockfile resolves. */
  version: string;
  /** The licence string the package declares, character for character. */
  declared: string;
  /** The allowed licence the project takes the package under. */
  takenUnder: string;
  /** File inside the package that holds that licence's text, e.g. `LICENSE.MIT`. */
  file: string;
  reason: string;
}

export const LICENSE_ELECTIONS: readonly LicenseElection[] = [
  {
    name: 'ibantools',
    version: '4.5.4',
    declared: 'MIT or MPL-2.0',
    takenUnder: 'MIT',
    file: 'LICENSE.MIT',
    // Its plain LICENSE file is the single line "MIT OR MPL-2.0", so the bundler would carry no licence text at all.
    reason: 'Dual-licensed; the declaration is not an SPDX expression.',
  },
];
