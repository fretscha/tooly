import * as v from 'valibot';
import { bytes, defineModeSpec, defineToolSpec } from '../../contract.ts';

const MAX_FILE_BYTES = 1_048_576;

export const encodeModeSpec = defineModeSpec({
  id: 'encode',
  title: 'File to Base64',
  input: v.object({
    data: v.pipe(
      bytes(),
      v.check((data) => data.length <= MAX_FILE_BYTES, 'The file must not be larger than 1,048,576 bytes (1 MiB).'),
    ),
    mime: v.optional(v.pipe(v.string(), v.maxLength(255))),
    dataUri: v.optional(v.boolean(), false),
  }),
  output: v.object({ text: v.string() }),
  runsOn: 'browser',
  binary: { input: 'data' },
  persistFields: ['dataUri'],
  example: { data: new Uint8Array([0x89, 0x50, 0x4e, 0x47]), mime: 'image/png', dataUri: true },
});

export const decodeModeSpec = defineModeSpec({
  id: 'decode',
  title: 'Base64 to file',
  input: v.object({ text: v.pipe(v.string(), v.maxLength(1_500_000)) }),
  output: v.object({ data: bytes(), mime: v.string() }),
  runsOn: 'browser',
  // Decoding 1.4 M characters takes ~70 ms of uninterruptible main-thread time.
  heavy: true,
  binary: { output: { field: 'data', mimeField: 'mime' } },
  example: { text: 'data:image/png;base64,iVBORw==' },
});

export const fileBase64Spec = defineToolSpec({
  slug: 'file-base64',
  name: 'File ↔ Base64',
  description: 'Encode a file as Base64 or a data URI, and turn Base64 or a data URI back into a file.',
  category: 'encode',
  keywords: ['file', 'base64', 'data uri', 'data url', 'image', 'binary', 'encode', 'decode', 'mime'],
  aliases: [{ slug: 'base64-file-converter', mode: 'encode' }],
  modes: [encodeModeSpec, decodeModeSpec],
});
