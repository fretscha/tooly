import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

// A URL can carry credentials and tokens in its userinfo and query, so `url` is in neither urlFields nor persistFields:
// it reaches neither the page URL nor browser storage.
export const parseModeSpec = defineModeSpec({
  id: 'parse',
  title: 'Parse',
  input: v.object({ url: v.pipe(v.string(), v.minLength(1), v.maxLength(2_000)) }),
  output: v.object({
    protocol: v.string(),
    username: v.string(),
    password: v.string(),
    hostname: v.string(),
    port: v.string(),
    pathname: v.string(),
    search: v.string(),
    hash: v.string(),
    origin: v.string(),
    params: v.array(v.object({ key: v.string(), value: v.string() })),
  }),
  runsOn: 'browser',
  example: { url: 'https://user@example.org:8443/a/b?x=1&x=2&y=%C3%A9#frag' },
});

export const urlSpec = defineToolSpec({
  slug: 'url',
  name: 'URL parser',
  description:
    'Split a URL into protocol, credentials, host, port, path, query and fragment, and list the query parameters decoded and in order. Credentials stay percent-encoded and an international host name is shown in Punycode.',
  category: 'web',
  keywords: ['url', 'uri', 'parse', 'query', 'parameters', 'host', 'port', 'path', 'fragment', 'origin'],
  aliases: [{ slug: 'url-parser', mode: 'parse' }],
  modes: [parseModeSpec],
});
