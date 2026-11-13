import { svelte } from '@sveltejs/vite-plugin-svelte';
import { svelteTesting } from '@testing-library/svelte/vite';
import { defineProject } from 'vitest/config';
import { toolSlugsDefine } from './toolSlugs.ts';

export default defineProject({
  plugins: [svelte(), svelteTesting()],
  define: toolSlugsDefine,
  test: {
    name: 'web',
    environment: 'jsdom',
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
    setupFiles: ['./src/testSetup.ts'],
  },
});
