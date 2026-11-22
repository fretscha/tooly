import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

const typesOutput = v.object({ types: v.array(v.string()) });

export const byExtensionModeSpec = defineModeSpec({
  id: 'by-extension',
  title: 'By extension',
  input: v.object({ extension: v.pipe(v.string(), v.minLength(1), v.maxLength(32)) }),
  output: typesOutput,
  runsOn: 'browser',
  urlFields: ['extension'],
  example: { extension: '.mp4' },
});

export const byTypeModeSpec = defineModeSpec({
  id: 'by-type',
  title: 'By type',
  input: v.object({ type: v.pipe(v.string(), v.minLength(3), v.maxLength(128)) }),
  output: v.object({
    extensions: v.array(v.string()),
    compressible: v.nullable(v.boolean()),
    charset: v.string(),
  }),
  runsOn: 'browser',
  urlFields: ['type'],
  example: { type: 'image/jpeg' },
});

export const listModeSpec = defineModeSpec({
  id: 'list',
  title: 'List',
  input: v.object({ query: v.optional(v.pipe(v.string(), v.maxLength(64)), '') }),
  output: v.object({
    total: v.number(),
    entries: v.array(v.object({ type: v.string(), extensions: v.string() })),
  }),
  runsOn: 'browser',
  urlFields: ['query'],
  example: { query: 'image/' },
});

export const mimeSpec = defineToolSpec({
  slug: 'mime',
  name: 'MIME types',
  description:
    'Find the MIME types registered for a file extension, the extensions, compressibility and default charset of a type, or browse the types that have a file extension (the first 200 matches of a query of up to 64 characters). Data comes from the mime-db database.',
  category: 'web',
  keywords: ['mime', 'media type', 'content-type', 'extension', 'file type', 'content type'],
  aliases: [{ slug: 'mime-types', mode: 'by-extension' }],
  modes: [byExtensionModeSpec, byTypeModeSpec, listModeSpec],
});
