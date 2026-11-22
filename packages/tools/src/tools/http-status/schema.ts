import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

const CATEGORIES = ['informational', 'success', 'redirection', 'client-error', 'server-error'] as const;

export const listModeSpec = defineModeSpec({
  id: 'list',
  title: 'List',
  input: v.object({ query: v.optional(v.pipe(v.string(), v.maxLength(64)), '') }),
  output: v.object({
    entries: v.array(
      v.object({
        code: v.number(),
        name: v.string(),
        category: v.picklist(CATEGORIES),
        description: v.string(),
      }),
    ),
  }),
  runsOn: 'browser',
  urlFields: ['query'],
  example: { query: 'teapot' },
});

export const httpStatusSpec = defineToolSpec({
  slug: 'http-status',
  name: 'HTTP status codes',
  description:
    'Look up the 62 assigned HTTP status codes: the code, the name the IANA registry gives it, and what it tells the client. An optional query of up to 64 characters narrows the list by code, name or description.',
  category: 'web',
  keywords: ['http', 'status', 'code', 'error', '404', '500', 'response', 'reference', 'rest'],
  aliases: [{ slug: 'http-status-codes', mode: 'list' }],
  modes: [listModeSpec],
});
