import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: { main: 'src/main.ts' },
  format: 'esm',
  platform: 'node',
  target: 'node24',
  clean: true,
  // The workspace packages are TypeScript sources and are not published separately, so they ship inside the bundle.
  deps: { alwaysBundle: [/^@tooly\//], onlyBundle: false },
  // package.json `bin` names main.js; tsdown would otherwise emit .mjs for a package that also targets Node.
  fixedExtension: false,
});
