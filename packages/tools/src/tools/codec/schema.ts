import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

const input = v.object({
  codec: v.picklist(['base64', 'base64url', 'url', 'html-entities', 'binary', 'unicode-escape', 'nato']),
  text: v.pipe(v.string(), v.maxLength(1_000_000)),
});
const output = v.object({ text: v.string() });

const shared = {
  input,
  output,
  runsOn: 'browser' as const,
  // Encoding 1 MB can expand to ~18 MB and block the event loop for hundreds of milliseconds.
  heavy: true,
  urlFields: ['codec'],
  persistFields: ['codec'],
};

export const encodeModeSpec = defineModeSpec({
  ...shared,
  id: 'encode',
  title: 'Encode',
  example: { codec: 'base64', text: 'héllo 👋' },
});

export const decodeModeSpec = defineModeSpec({
  ...shared,
  id: 'decode',
  title: 'Decode',
  example: { codec: 'base64', text: 'aMOpbGxvIPCfkYs=' },
});

export const codecSpec = defineToolSpec({
  slug: 'codec',
  name: 'Codec',
  description:
    'Encode and decode text as Base64, Base64URL, URL, HTML entities, binary, Unicode escapes or NATO alphabet.',
  category: 'encode',
  keywords: [
    'base64',
    'url',
    'html',
    'entities',
    'binary',
    'unicode',
    'escape',
    'nato',
    'phonetic',
    'encode',
    'decode',
  ],
  aliases: [
    { slug: 'base64-string-converter', mode: 'encode', params: { codec: 'base64' } },
    { slug: 'url-encoder', mode: 'encode', params: { codec: 'url' } },
    { slug: 'html-entities', mode: 'encode', params: { codec: 'html-entities' } },
    { slug: 'text-to-binary', mode: 'encode', params: { codec: 'binary' } },
    { slug: 'text-to-unicode', mode: 'encode', params: { codec: 'unicode-escape' } },
    { slug: 'text-to-nato-alphabet', mode: 'encode', params: { codec: 'nato' } },
  ],
  modes: [encodeModeSpec, decodeModeSpec],
});
