// Build-time only. Erasable TypeScript, no imports.

/**
 * Packages that declare an allowed licence but ship no licence text, for which tooly supplies the standard text
 * (see licenses.ts for the rules that keep this list honest). Each entry is reviewed by hand: the copyright line is
 * the package's own author field, with a year only if the package states one. No wildcards, no version ranges: a new
 * version of the package needs a new look at what it ships.
 */
export interface LicenseFallback {
  name: string;
  /** Exact version; it must be the one the lockfile resolves. */
  version: string;
  /** Only the standard MIT text is available as a fallback. */
  license: 'MIT';
  copyright: string;
  reason: string;
}

export const LICENSE_FALLBACKS: readonly LicenseFallback[] = [
  {
    name: '@nodable/entities',
    version: '3.1.0',
    license: 'MIT',
    // From the package's author field ("Amit Gupta"); it states no year, so none is given.
    copyright: 'Copyright (c) Amit Gupta',
    reason: 'Dependency of fast-xml-parser. Its package.json and README declare MIT, but no release includes a file.',
  },
  {
    name: 'change-case',
    version: '5.4.4',
    license: 'MIT',
    // From the package's author field ("Blake Embrey"); it states no year, so none is given.
    copyright: 'Copyright (c) Blake Embrey',
    reason:
      'Dependency of the text transform tool. Its package.json and README declare MIT, but the release ships no licence file.',
  },
  {
    name: 'email-normalizer',
    version: '1.0.0',
    license: 'MIT',
    // From the package's author field ("Corentin Th"); it states no year, so none is given.
    copyright: 'Copyright (c) Corentin Th',
    reason:
      'Dependency of the email normaliser tool. Its package.json declares MIT, but the release ships only its dist folder, with no licence file.',
  },
  {
    name: 'javascript-natural-sort',
    version: '0.7.1',
    license: 'MIT',
    // From the package's author field ("Jim Palmer (based on ...)"); it states no year, so none is given.
    copyright: 'Copyright (c) Jim Palmer',
    reason:
      'Dependency of mathjs (math evaluator). Its package.json declares MIT, but the release ships no licence file.',
  },
  {
    name: 'seedrandom',
    version: '3.0.5',
    license: 'MIT',
    // The author field says "David Bau"; the README and seedrandom.js state this line, year included.
    copyright: 'Copyright 2019 David Bau',
    reason:
      'Dependency of mathjs (math evaluator). Its package.json declares MIT and its README and source carry the MIT text, but the release ships no licence file.',
  },
];

export const MIT_TEXT = (copyright: string): string => `MIT License

${copyright}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;
