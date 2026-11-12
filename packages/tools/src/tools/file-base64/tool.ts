import { decodeFile, encodeFile } from '@tooly/core';
import * as v from 'valibot';
import { bytes, defineMode, defineTool } from '../../contract.ts';

const MAX_FILE_BYTES = 1_048_576;

const encodeInput = v.object({
  data: v.pipe(
    bytes(),
    v.check((data) => data.length <= MAX_FILE_BYTES, 'The file must not be larger than 1,048,576 bytes (1 MiB).'),
  ),
  mime: v.optional(v.pipe(v.string(), v.maxLength(255))),
  dataUri: v.optional(v.boolean(), false),
});
const encodeOutput = v.object({ text: v.string() });

const decodeInput = v.object({ text: v.pipe(v.string(), v.maxLength(1_500_000)) });
const decodeOutput = v.object({ data: bytes(), mime: v.string() });

export const fileBase64Tool = defineTool({
  slug: 'file-base64',
  name: 'File ↔ Base64',
  description: 'Encode a file as Base64 or a data URI, and turn Base64 or a data URI back into a file.',
  category: 'encode',
  keywords: ['file', 'base64', 'data uri', 'data url', 'image', 'binary', 'encode', 'decode', 'mime'],
  aliases: [{ slug: 'base64-file-converter', mode: 'encode' }],
  modes: [
    defineMode({
      id: 'encode',
      title: 'File to Base64',
      input: encodeInput,
      output: encodeOutput,
      runsOn: 'browser',
      binary: { input: 'data' },
      persistFields: ['dataUri'],
      example: { data: new Uint8Array([0x89, 0x50, 0x4e, 0x47]), mime: 'image/png', dataUri: true },
      run: ({ data, mime, dataUri }) => ({
        text: encodeFile({ data, dataUri, ...(mime === undefined ? {} : { mime }) }),
      }),
    }),
    defineMode({
      id: 'decode',
      title: 'Base64 to file',
      input: decodeInput,
      output: decodeOutput,
      runsOn: 'browser',
      // Decoding 1.4 M characters takes ~70 ms of uninterruptible main-thread time.
      heavy: true,
      binary: { output: { field: 'data', mimeField: 'mime' } },
      example: { text: 'data:image/png;base64,iVBORw==' },
      run: ({ text }) => decodeFile(text),
    }),
  ],
});
