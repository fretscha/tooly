import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The server package directory in both layouts: this file is src/paths.ts when run from source and the bundle is
 * dist/main.js, so one level up is the package in each case. Files that ship next to the code (vendor/) are found
 * relative to it, which keeps the lookup independent of the working directory.
 */
export const SERVER_PACKAGE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
