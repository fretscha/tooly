import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

const formatId = v.picklist(['json', 'yaml', 'toml', 'xml']);
const outputId = v.picklist(['json', 'yaml', 'toml', 'xml', 'csv']);
const text = v.pipe(v.string(), v.maxLength(1_000_000));

export const convertModeSpec = defineModeSpec({
  id: 'convert',
  title: 'Convert',
  input: v.object({
    from: formatId,
    to: outputId,
    text,
    // Indent 0 minifies JSON; YAML cannot go below 2, so 0 and 1 produce 2 spaces there.
    indent: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(8)), 2),
    // CSV output only: prefixes text cells that a spreadsheet would run as a formula.
    escapeFormulas: v.optional(v.boolean(), false),
  }),
  output: v.object({ text: v.string() }),
  example: { from: 'json', to: 'yaml', text: '{"name":"tooly","tags":["a","b"]}', indent: 2 },
  runsOn: 'browser',
  heavy: true,
  urlFields: ['from', 'to', 'indent', 'escapeFormulas'],
  persistFields: ['indent'],
});

export const validateModeSpec = defineModeSpec({
  id: 'validate',
  title: 'Validate',
  input: v.object({ format: formatId, text }),
  output: v.object({
    valid: v.boolean(),
    errors: v.array(v.object({ message: v.string(), line: v.optional(v.number()), column: v.optional(v.number()) })),
  }),
  example: { format: 'json', text: '{"a":1}' },
  runsOn: 'browser',
  // Parsing a document of up to 1 MB takes a noticeable time (about 0.4 s for 50,000 YAML keys), and inline work cannot
  // be interrupted.
  heavy: true,
});

export const formatSpec = defineToolSpec({
  slug: 'format',
  name: 'Format Studio',
  description:
    'Convert, format, minify and validate JSON, YAML, TOML and XML, and write lists of objects as CSV. Large integers keep every digit. Indent 0 or 1 gives 2 for YAML output; 0 minifies JSON and XML; TOML output ignores indent; so does CSV. TOML date-times keep milliseconds only. With formula neutralising on, CSV header cells are neutralised as well as data cells.',
  category: 'data-formats',
  keywords: ['json', 'yaml', 'toml', 'xml', 'csv', 'convert', 'format', 'minify', 'validate', 'pretty', 'viewer'],
  aliases: [
    { slug: 'json-to-yaml-converter', mode: 'convert', params: { from: 'json', to: 'yaml' } },
    { slug: 'yaml-to-json-converter', mode: 'convert', params: { from: 'yaml', to: 'json' } },
    { slug: 'json-to-toml', mode: 'convert', params: { from: 'json', to: 'toml' } },
    { slug: 'toml-to-json', mode: 'convert', params: { from: 'toml', to: 'json' } },
    { slug: 'toml-to-yaml', mode: 'convert', params: { from: 'toml', to: 'yaml' } },
    { slug: 'yaml-to-toml', mode: 'convert', params: { from: 'yaml', to: 'toml' } },
    { slug: 'json-to-csv', mode: 'convert', params: { from: 'json', to: 'csv' } },
    { slug: 'json-to-xml', mode: 'convert', params: { from: 'json', to: 'xml' } },
    { slug: 'xml-to-json', mode: 'convert', params: { from: 'xml', to: 'json' } },
    { slug: 'xml-formatter', mode: 'convert', params: { from: 'xml', to: 'xml' } },
    { slug: 'json-minify', mode: 'convert', params: { from: 'json', to: 'json', indent: '0' } },
    { slug: 'json-viewer', mode: 'convert', params: { from: 'json', to: 'json' } },
    { slug: 'json-prettify', mode: 'convert', params: { from: 'json', to: 'json' } },
    { slug: 'yaml-prettify', mode: 'convert', params: { from: 'yaml', to: 'yaml' } },
    { slug: 'yaml-viewer', mode: 'convert', params: { from: 'yaml', to: 'yaml' } },
  ],
  modes: [convertModeSpec, validateModeSpec],
});
