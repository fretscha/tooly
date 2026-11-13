// Run with `pnpm new-tool <slug> --category <category> [--server]`. Node strips the types, so this file must stay
// erasable TypeScript. All logic lives in scripts/lib/generateTool.ts; this is only argument handling and output.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { CATEGORIES } from '../packages/tools/src/contract.ts';
import { GenerateToolError, generateTool } from './lib/generateTool.ts';

const USAGE = `Usage: pnpm new-tool <slug> --category <category> [--server]

  <slug>        kebab-case name of the tool, at most 40 characters (for example "url-parser")
  --category    one of: ${CATEGORIES.join(', ')}
  --server      the tool runs on the server (its input is sent to the API); default is in the browser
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
if (slug === undefined || extra.length > 0 || values.category === undefined) {
  const problem =
    slug === undefined
      ? 'missing <slug>'
      : extra.length > 0
        ? `expected one slug, got ${String(positionals.length)}`
        : 'missing --category';
  console.error(`[new-tool] ${problem}\n\n${USAGE}`);
  process.exit(1);
}

const root = values.root ?? fileURLToPath(new URL('..', import.meta.url));
try {
  const result = generateTool({ root, slug, category: values.category, server: values.server });
  console.log(`[new-tool] created ${slug}:`);
  for (const file of result.created) console.log(`  + ${file}`);
  for (const file of result.modified) console.log(`  ~ ${file}`);
  console.log(`
Next steps:
  1. Write the first real test in packages/core/src/${slug}/${slug}.test.ts (it fails on purpose: "replace me"), then implement.
  2. Fill in name, description, keywords, aliases, schemas and example in packages/tools/src/tools/${slug}/schema.ts,
     and the run functions in packages/tools/src/tools/${slug}/tool.ts.
  3. Add an end-to-end driver for the tool to tests/e2e/drivers.ts (the smoke spec fails without one).
  4. Replace the "[TODO de]" German texts in apps/web/messages/de.json.
  5. Run "pnpm openapi:write" to refresh apps/server/openapi.snapshot.json.
  6. Run pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build.
See docs/adding-a-tool.md for the details.`);
} catch (error) {
  if (error instanceof GenerateToolError) fail(error.message);
  console.error(`[new-tool] unexpected failure at ${new Date().toISOString()}:`, error);
  process.exit(1);
}
