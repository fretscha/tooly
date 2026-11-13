import { convertFormat, validateFormat } from '@tooly/core';
import * as v from 'valibot';
import { defineMode, defineTool } from '../../contract.ts';

const formatId = v.picklist(['json', 'yaml']);
const text = v.pipe(v.string(), v.maxLength(1_000_000));

export const formatTool = defineTool({
  slug: 'format',
  name: 'Format Studio',
  description:
    'Convert, format, minify and validate JSON and YAML. Large integers keep every digit. Indent 0 or 1 gives 2 for YAML output; 0 minifies JSON.',
  category: 'data-formats',
  keywords: ['json', 'yaml', 'convert', 'format', 'minify', 'validate', 'pretty', 'viewer'],
  aliases: [
    { slug: 'json-to-yaml-converter', mode: 'convert', params: { from: 'json', to: 'yaml' } },
    { slug: 'yaml-to-json-converter', mode: 'convert', params: { from: 'yaml', to: 'json' } },
    { slug: 'json-minify', mode: 'convert', params: { from: 'json', to: 'json', indent: '0' } },
    { slug: 'json-viewer', mode: 'convert', params: { from: 'json', to: 'json' } },
    { slug: 'json-prettify', mode: 'convert', params: { from: 'json', to: 'json' } },
    { slug: 'yaml-prettify', mode: 'convert', params: { from: 'yaml', to: 'yaml' } },
    { slug: 'yaml-viewer', mode: 'convert', params: { from: 'yaml', to: 'yaml' } },
  ],
  modes: [
    defineMode({
      id: 'convert',
      title: 'Convert',
      input: v.object({
        from: formatId,
        to: formatId,
        text,
        // Indent 0 minifies JSON; YAML cannot go below 2, so 0 and 1 produce 2 spaces there.
        indent: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(8)), 2),
      }),
      output: v.object({ text: v.string() }),
      example: { from: 'json', to: 'yaml', text: '{"name":"tooly","tags":["a","b"]}', indent: 2 },
      runsOn: 'browser',
      heavy: true,
      urlFields: ['from', 'to', 'indent'],
      persistFields: ['indent'],
      run: (input) => ({ text: convertFormat(input) }),
    }),
    defineMode({
      id: 'validate',
      title: 'Validate',
      input: v.object({ format: formatId, text }),
      output: v.object({
        valid: v.boolean(),
        errors: v.array(
          v.object({ message: v.string(), line: v.optional(v.number()), column: v.optional(v.number()) }),
        ),
      }),
      example: { format: 'json', text: '{"a":1}' },
      runsOn: 'browser',
      // The YAML duplicate-key check is quadratic (~40k keys take seconds); inline work cannot be interrupted.
      heavy: true,
      run: ({ format, text: source }) => validateFormat(format, source),
    }),
  ],
});
