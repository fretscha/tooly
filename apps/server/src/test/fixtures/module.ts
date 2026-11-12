import { pathToFileURL } from 'node:url';

export const FIXTURE_REGISTRY_MODULE = pathToFileURL(new URL('./registry.ts', import.meta.url).pathname).href;
