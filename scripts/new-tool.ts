// Run with `pnpm new-tool <slug> --category <category> [--server] [--ui custom]`. Node strips the types, so this file
// must stay erasable TypeScript. All logic lives in scripts/lib/generateTool.ts; this is only argument handling and
// output.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { CATEGORIES } from '../packages/tools/src/contract.ts';
import { GenerateToolError, generateTool } from './lib/generateTool.ts';

const USAGE = `Usage: pnpm new-tool <slug> --category <category> [--server] [--ui custom]

  <slug>        kebab-case name of the tool, at most 40 characters (for example "url-parser")
  --category    one of: ${CATEGORIES.join(', ')}
  --server      the tool runs on the server (its input is sent to the API); default is in the browser
  --ui custom   write a UI.svelte of its own; by default the tool renders through the generic form UI
  --root <dir>  workspace root (default: the repository this script lives in; used by the tests)
`;

function fail(message: string): never {
  console.error(`[new-tool] ${message}`);
  process.exit(1);
}

function parse(argv: string[]) {
  try {
    return parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        category: { type: 'string' },
        server: { type: 'boolean', default: false },
        ui: { type: 'string' },
        root: { type: 'string' },
        help: { type: 'boolean', short: 'h', default: false },
      },
    });
  } catch (error) {
    console.error(`[new-tool] ${error instanceof Error ? error.message : String(error)}\n\n${USAGE}`);
    return process.exit(1);
  }
}

const { values, positionals } = parse(process.argv.slice(2));
if (values.help) {
  console.log(USAGE);
  process.exit(0);
}
const [slug, ...extra] = positionals;
const badUi = values.ui !== undefined && values.ui !== 'custom';
if (slug === undefined || extra.length > 0 || values.category === undefined || badUi) {
  const problem =
    slug === undefined
      ? 'missing <slug>'
      : extra.length > 0
        ? `expected one slug, got ${String(positionals.length)}`
        : badUi
          ? '--ui only accepts "custom"'
          : 'missing --category';
  console.error(`[new-tool] ${problem}\n\n${USAGE}`);
  process.exit(1);
}

const root = values.root ?? fileURLToPath(new URL('..', import.meta.url));
try {
  const ui = values.ui === 'custom' ? 'custom' : 'form';
  const result = generateTool({ root, slug, category: values.category, server: values.server, ui });
  console.log(`[new-tool] created ${slug}:`);
  for (const file of result.created) console.log(`  + ${file}`);
  for (const file of result.modified) console.log(`  ~ ${file}`);
  const messageId = slug.replaceAll('-', '_');
  const uiStep =
    ui === 'custom'
      ? '3. Add an end-to-end driver for the tool to tests/e2e/drivers.ts (the smoke spec fails without one).'
      : `3. Give every input field and output field a label in both catalogues: tool_${messageId}_field_<field> and
     tool_${messageId}_out_<field> (a test fails while one is missing). The generic form UI and its e2e driver do the
     rest.`;
  console.log(`
Next steps:
  1. Write the first real test in packages/core/src/${slug}/${slug}.test.ts (it fails on purpose: "replace me"), then
     implement.
  2. Fill in name, description, keywords, aliases, schemas and example in packages/tools/src/tools/${slug}/schema.ts,
     and the run functions in packages/tools/src/tools/${slug}/tool.ts.
  ${uiStep}
  4. Replace the "[TODO de]" German texts in apps/web/messages/de.json.
  5. Run "pnpm openapi:write" to refresh apps/server/openapi.snapshot.json.
  6. Run pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build.
See docs/adding-a-tool.md for the details.`);
} catch (error) {
  if (error instanceof GenerateToolError) fail(error.message);
  console.error(`[new-tool] unexpected failure at ${new Date().toISOString()}:`, error);
  process.exit(1);
}
