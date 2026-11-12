import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    passWithNoTests: true,
    projects: [
      { test: { name: 'core', root: './packages/core', include: ['src/**/*.test.ts'] } },
      { test: { name: 'scripts', root: './scripts', include: ['*.test.ts', 'lib/**/*.test.ts'] } },
      { test: { name: 'tools', root: './packages/tools', include: ['src/**/*.test.ts'] } },
      { test: { name: 'cli', root: './packages/cli', include: ['src/**/*.test.ts'] } },
      { test: { name: 'server', root: './apps/server', include: ['src/**/*.test.ts'] } },
      // Own config file: the web project needs the Svelte plugin and jsdom, resolved from apps/web.
      './apps/web/vitest.config.ts',
    ],
  },
});
