// Run with `pnpm openapi:write`. Node strips the types, so this file must stay erasable TypeScript.
import { readFileSync, writeFileSync } from 'node:fs';
// Relative on purpose: the repo root is not a workspace package and has no dependency on @tooly/tools.
import { registry } from '../packages/tools/src/index.ts';
import { buildOpenApi } from '../apps/server/src/api/openapi.ts';

const serverDir = new URL('../apps/server/', import.meta.url);
const { version } = JSON.parse(readFileSync(new URL('package.json', serverDir), 'utf8')) as { version: string };

const document = buildOpenApi(registry, { includeServerModes: true, version });
const target = new URL('openapi.snapshot.json', serverDir);
writeFileSync(target, `${JSON.stringify(document, null, 2)}\n`);
console.log(`[openapi] wrote ${target.pathname}`);
