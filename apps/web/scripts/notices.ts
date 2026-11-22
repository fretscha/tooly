// Build-time only: imported by astro.config.ts and run by Node during `astro build`, never bundled for the browser.
// Erasable TypeScript, Node built-ins and the shared notice generator only.

import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { LICENSE_ELECTIONS } from '../../../scripts/lib/licenses/licenseElections.ts';
import { LICENSE_FALLBACKS } from '../../../scripts/lib/licenses/licenseFallbacks.ts';
import {
  libphonenumberMetadataSection,
  ouiDataSection,
  renderLicenseFile,
  type BundledPackage,
} from '../../../scripts/lib/licenses/licenses.ts';

export const NOTICE_FILE = 'THIRD_PARTY_LICENSES.txt';

const NOTICE_TITLE = 'Third-party software contained in the tooly web app (the files of this static build).';

const NODE_MODULES = '/node_modules/';

/** Package name and version for every module id under node_modules; a pnpm path names the package after its last
 *  `node_modules/` segment, with the scope when there is one. */
export function packagesOf(moduleIds: Iterable<string>): Array<{ name: string; dir: string }> {
  const byDir = new Map<string, string>();
  for (const id of moduleIds) {
    // `\0` marks a virtual module (a bundler helper, or a proxy of a real module that is listed by its own id).
    if (id.startsWith('\0')) continue;
    const path = id.split('?')[0] ?? '';
    const at = path.lastIndexOf(NODE_MODULES);
    if (at === -1) continue;
    const [first = '', second = ''] = path.slice(at + NODE_MODULES.length).split('/');
    const name = first.startsWith('@') ? `${first}/${second}` : first;
    // `.pnpm` and `.vite` are tool directories, not packages; workspace packages are tooly itself, not third-party.
    if (name === '' || name.endsWith('/') || name.startsWith('.') || name.startsWith('@tooly/')) continue;
    byDir.set(`${path.slice(0, at)}${NODE_MODULES}${name}`, name);
  }
  return [...byDir]
    .map(([dir, name]) => ({ name, dir }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.dir.localeCompare(b.dir));
}

/** Packages whose code or data reaches the browser without a module id (CSS frameworks, icons, fonts, data files). */
export const ASSET_PACKAGES: readonly string[] = [
  // Astro writes its island and hydration-directive scripts inline into every page.
  'astro',
  // ...and the island script among them is the prebuilt string of this Astro dependency
  // (dist/internal/server/astro-island.prebuilt.js). It also holds a Babel typeof helper compiled into that string;
  // Babel's MIT text is in the notice already through @babel/runtime, which the client chunks bundle.
  '@astrojs/runtime',
  // `pnpm run paraglide` compiles this package's runtime into src/paraglide/, a workspace path that has no
  // node_modules segment, and the client chunks bundle it from there.
  '@inlang/paraglide-js',
  // The stylesheet: Tailwind's preflight and utilities, and daisyUI's components and themes (src/styles/global.css).
  'tailwindcss',
  'daisyui',
];

// The names rollup-plugin-license looks for (the server's notice), at the top of the package only.
const LICENSE_NAME = /^licen[cs]e[^#%&*:<>?/\\{|}]*$/i;
const NOTICE_NAME = /^notice[^#%&*:<>?/\\{|}]*$/i;

function readTopLevel(dir: string, pattern: RegExp): string | null {
  // The plain name first (LICENSE before LICENSE.Apache), so the result does not depend on directory order.
  const names = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && pattern.test(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => a.length - b.length || a.localeCompare(b));
  const first = names[0];
  return first === undefined ? null : readFileSync(join(dir, first), 'utf8');
}

/** What the notice needs from one installed package directory. */
export function readBundledPackage(dir: string, expectedName: string): BundledPackage {
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
    name?: unknown;
    version?: unknown;
    license?: unknown;
  };
  if (manifest.name !== expectedName)
    throw new Error(`${dir}: expected the package ${expectedName}, found ${String(manifest.name)}.`);
  const declared = manifest.license;
  // The old object form `{ "type": "MIT" }` still occurs; anything else counts as no licence and fails the build.
  const license =
    typeof declared === 'string'
      ? declared
      : typeof declared === 'object' && declared !== null && typeof (declared as { type?: unknown }).type === 'string'
        ? (declared as { type: string }).type
        : null;
  return {
    name: expectedName,
    version: typeof manifest.version === 'string' ? manifest.version : 'unknown',
    license,
    licenseText: readTopLevel(dir, LICENSE_NAME),
    noticeText: readTopLevel(dir, NOTICE_NAME),
  };
}

/**
 * The installed directory of an ASSET_PACKAGES entry: a dependency of the web app, or (with pnpm, next to the real
 * astro directory) one of Astro's own dependencies.
 */
export function assetPackageDir(name: string, webDir: string): string {
  const own = join(webDir, 'node_modules', name);
  if (existsSync(own)) return realpathSync(own);
  const astro = join(webDir, 'node_modules', 'astro');
  const besideAstro = existsSync(astro) ? join(dirname(realpathSync(astro)), name) : '';
  if (besideAstro && existsSync(besideAstro)) return realpathSync(besideAstro);
  throw new Error(`${name} is listed in ASSET_PACKAGES but is not installed for ${webDir}.`);
}

/**
 * The web build's notice, in the format of the server's (renderLicenseFile, with the same fallbacks and elections and
 * the same extra sections for data that no module id names). Throws, failing the build, for a package that the
 * licence policy refuses or that ships no licence text.
 */
export function webNotice(moduleIds: Iterable<string>, webDir: string): string {
  const found = packagesOf(moduleIds);
  if (found.length === 0) throw new Error('No third-party module was recorded in the client or worker chunks.');
  const dirs = new Map(found.map((p) => [p.dir, p.name]));
  for (const name of ASSET_PACKAGES) dirs.set(assetPackageDir(name, webDir), name);
  const packages = [...dirs].map(([dir, name]) => ({ dir, bundled: readBundledPackage(dir, name) }));
  // For a licence election: the named file of exactly the bundled package and version.
  const readPackageFile = (name: string, version: string, file: string): string | null => {
    const p = packages.find(({ bundled }) => bundled.name === name && bundled.version === version);
    return p && existsSync(join(p.dir, file)) ? readFileSync(join(p.dir, file), 'utf8') : null;
  };
  // Found from the core package, which depends on both, as the server build does.
  const core = createRequire(join(webDir, '..', '..', 'packages', 'core', 'package.json'));
  return renderLicenseFile(
    packages.map((p) => p.bundled),
    [
      ouiDataSection(dirname(core.resolve('oui-data'))),
      libphonenumberMetadataSection(dirname(core.resolve('libphonenumber-js/package.json'))),
    ],
    LICENSE_FALLBACKS,
    LICENSE_ELECTIONS,
    readPackageFile,
    NOTICE_TITLE,
  );
}
