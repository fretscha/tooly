import { defineConfig } from 'tsdown';

// piscina cannot be inlined: it starts its own bootstrap file (node_modules/piscina/dist/worker.js) in each thread,
// and that bootstrap must share one module instance with the worker script for `workerData` to be populated.
const RUNTIME_EXTERNAL = 'piscina';

export default defineConfig({
  // The worker is a separate entry because piscina starts it by file name in a new thread.
  entry: { main: 'src/main.ts', worker: 'src/worker/worker.ts' },
  format: 'esm',
  platform: 'node',
  target: 'node24',
  clean: true,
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
});
