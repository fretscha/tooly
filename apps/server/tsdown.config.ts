import license from 'rollup-plugin-license';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { defineConfig } from 'tsdown';
import { LICENSE_ELECTIONS } from './src/build/licenseElections.ts';
import { LICENSE_FALLBACKS } from './src/build/licenseFallbacks.ts';
import { libphonenumberMetadataSection, renderLicenseFile } from './src/build/licenses.ts';

// piscina cannot be inlined: it starts its own bootstrap file (node_modules/piscina/dist/worker.js) in each thread,
// and that bootstrap must share one module instance with the worker script for `workerData` to be populated.
const scalarSha256 = (JSON.parse(readFileSync('vendor/scalar/VENDORED.json', 'utf8')) as { sha256: string }).sha256;
const RUNTIME_EXTERNAL = 'piscina';
const piscinaVersion = (JSON.parse(readFileSync('node_modules/piscina/package.json', 'utf8')) as { version: string })
  .version;

// The MAC lookup table is a committed extract of oui-data (packages/core/scripts/generate-oui.ts), so no module of the
// package is inlined and the licence plugin cannot see it: its notice is added here by hand. `exports` of the package
// lists only its JSON file, so the licence is read from beside it.
const ouiDir = dirname(createRequire(new URL('../../packages/core/package.json', import.meta.url)).resolve('oui-data'));
const ouiVersion = (JSON.parse(readFileSync(join(ouiDir, 'package.json'), 'utf8')) as { version: string }).version;

// The phone tool's numbering metadata is bundled with libphonenumber-js, whose package licence is MIT; the Apache text
// that the metadata falls under is a section of its own (`exports` lists package.json, so the directory is found there).
const phoneDir = dirname(
  createRequire(new URL('../../packages/core/package.json', import.meta.url)).resolve('libphonenumber-js/package.json'),
);

// For a licence election (licenseElections.ts): a file of the installed package, found from the core package that
// depends on it. The package's own `exports` may hide its files, so the directory is found from its entry point.
const coreRequire = createRequire(new URL('../../packages/core/package.json', import.meta.url));
function readPackageFile(name: string, version: string, file: string): string | null {
  let dir = dirname(coreRequire.resolve(name));
  while (
    !existsSync(join(dir, 'package.json')) ||
    (JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name?: string }).name !== name
  ) {
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`Cannot find the installed package ${name}.`);
    dir = parent;
  }
  const installed = (JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { version: string }).version;
  if (installed !== version) throw new Error(`${name}: the installed version is ${installed}, not ${version}.`);
  return existsSync(join(dir, file)) ? readFileSync(join(dir, file), 'utf8') : null;
}

export default defineConfig({
  // The worker is a separate entry because piscina starts it by file name in a new thread.
  entry: { main: 'src/main.ts', worker: 'src/worker/worker.ts' },
  format: 'esm',
  platform: 'node',
  target: 'node24',
  clean: true,
  // The expected hash of the vendored Scalar bundle travels inside the code, not next to the file it protects.
  define: { __SCALAR_SHA256__: JSON.stringify(scalarSha256) },
  // Everything else is inlined, so the image needs only piscina in node_modules (no package manager, no .ts sources).
  // The licences of the inlined packages are collected separately; see docker/Dockerfile.
  deps: {
    neverBundle: [RUNTIME_EXTERNAL],
    // The emitted files may import piscina and nothing else outside Node: a new bare import fails the build instead
    // of failing at runtime in an image that has no node_modules for it.
    onlyImport: [RUNTIME_EXTERNAL],
    // Bundle every other dependency, including those that sit in `dependencies` and would otherwise stay external.
    alwaysBundle: [/^(?!piscina$)/],
    onlyBundle: false,
  },
  // The image runs `node dist/main.js` and the pool loads dist/worker.js; the default would emit .mjs.
  fixedExtension: false,
  plugins: [
    // Derived from the modules the bundler actually inlined (workspace packages' dependencies included), so the
    // licence file cannot drift from dist/. piscina and the vendored Scalar bundle are shipped but not bundled.
    license({
      thirdParty: {
        output: {
          file: 'dist/THIRD_PARTY_LICENSES.txt',
          template: (dependencies) =>
            renderLicenseFile(
              dependencies.map((d) => ({
                name: d.name ?? 'unknown',
                version: d.version ?? 'unknown',
                license: d.license,
                licenseText: d.licenseText,
                noticeText: d.noticeText,
              })),
              [
                {
                  title: `piscina (${piscinaVersion}) - copied into the image, not bundled`,
                  text: readFileSync('node_modules/piscina/LICENSE', 'utf8'),
                },
                {
                  title: `oui-data (${ouiVersion}) - the IEEE registry extract behind the MAC address lookup`,
                  text: readFileSync(join(ouiDir, 'LICENSE'), 'utf8'),
                },
                libphonenumberMetadataSection(phoneDir),
                {
                  title: 'Scalar API Reference (vendor/scalar/standalone.js)',
                  text: 'Shipped unmodified under vendor/scalar/. Its licence and notices are in vendor/scalar/LICENSE and vendor/scalar/THIRD_PARTY_NOTICES.md.',
                },
              ],
              LICENSE_FALLBACKS,
              LICENSE_ELECTIONS,
              readPackageFile,
            ),
        },
      },
    }),
  ],
});
