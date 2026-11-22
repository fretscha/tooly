import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

// A safelink wraps a link from a private mail, so `url` is in neither urlFields nor persistFields.
export const decodeModeSpec = defineModeSpec({
  id: 'decode',
  title: 'Decode',
  // 8 000 characters: a wrapped link carries the original, percent-encoded, plus long tracking parameters.
  input: v.object({ url: v.pipe(v.string(), v.minLength(1), v.maxLength(8_000)) }),
  output: v.object({ url: v.string() }),
  runsOn: 'browser',
  example: {
    url: 'https://eur01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fexample.org%2Fpath%3Fa%3D1&data=05%7C01&sdata=abc&reserved=0',
  },
});

export const safelinkSpec = defineToolSpec({
  slug: 'safelink',
  name: 'Outlook safelink decoder',
  description:
    'Read the original link out of an Outlook safelink, the protection.outlook.com address that wraps links in mail. Any other address is refused.',
  category: 'web',
  keywords: ['safelink', 'safelinks', 'outlook', 'microsoft', 'office 365', 'protection', 'link', 'decode', 'unwrap'],
  aliases: [{ slug: 'safelink-decoder', mode: 'decode' }],
  modes: [decodeModeSpec],
});
