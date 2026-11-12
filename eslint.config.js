import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const networkGlobals = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource'].map((name) => ({
  name,
  message: 'Tool code must not use the network; only the shared server-call helper may.',
}));

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.astro/**',
      '**/coverage/**',
      '.superpowers/**',
      'docs/**',
      'apps/server/vendor/**',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.ts'],
    extends: [tseslint.configs.strictTypeChecked],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
  },
  {
    files: ['**/*.js'],
    extends: [tseslint.configs.disableTypeChecked],
  },
  {
    files: ['packages/core/**/*.ts', 'apps/web/src/tools/**/*.ts'],
    rules: {
      'no-restricted-globals': ['error', ...networkGlobals],
      'no-restricted-properties': [
        'error',
        { object: 'navigator', property: 'sendBeacon', message: 'Tool code must not use the network.' },
      ],
    },
  },
  {
    // Core is pure: time and randomness are injected through Deps.
    files: ['packages/core/**/*.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        { object: 'navigator', property: 'sendBeacon', message: 'Tool code must not use the network.' },
        { object: 'Math', property: 'random', message: 'Use the injected Deps for randomness.' },
        { object: 'Date', property: 'now', message: 'Use the injected Deps for time.' },
      ],
    },
  },
);
