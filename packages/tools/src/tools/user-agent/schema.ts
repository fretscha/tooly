import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

// `userAgent` is in the page URL so a link can share the string being looked at; a user agent is what a browser sends
// to every site it visits, not a credential.
export const parseModeSpec = defineModeSpec({
  id: 'parse',
  title: 'Parse',
  input: v.object({ userAgent: v.pipe(v.string(), v.maxLength(1_000)) }),
  output: v.object({
    browserName: v.string(),
    browserVersion: v.string(),
    engineName: v.string(),
    engineVersion: v.string(),
    osName: v.string(),
    osVersion: v.string(),
    osVersionName: v.string(),
    platformType: v.string(),
    platformVendor: v.string(),
    platformModel: v.string(),
  }),
  runsOn: 'browser',
  urlFields: ['userAgent'],
  example: {
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  },
});

export const userAgentSpec = defineToolSpec({
  slug: 'user-agent',
  name: 'User-agent parser',
  description:
    'Read a user-agent string and name the client software, rendering engine, operating system and hardware type it reports, with their versions. A field the string does not reveal is left empty.',
  category: 'web',
  keywords: ['user-agent', 'user agent', 'ua', 'browser', 'engine', 'os', 'device', 'platform', 'parser'],
  aliases: [{ slug: 'user-agent-parser', mode: 'parse' }],
  modes: [parseModeSpec],
});
