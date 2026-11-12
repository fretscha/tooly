import { generateIds, inspectId } from '@tooly/core';
import * as v from 'valibot';
import { defineMode, defineTool } from '../../contract.ts';

const kinds = ['uuid-v1', 'uuid-v4', 'uuid-v5', 'uuid-v6', 'uuid-v7', 'ulid', 'nanoid'] as const;

export const idTool = defineTool({
  slug: 'id',
  name: 'ID generator',
  description:
    'Generate UUIDs (v1, v4, v5, v6, v7), ULIDs and nanoids, and inspect the version and timestamp of an id.',
  category: 'ids',
  keywords: ['uuid', 'guid', 'ulid', 'nanoid', 'id', 'identifier', 'random', 'timestamp', 'generate'],
  aliases: [
    { slug: 'uuid-generator', mode: 'generate', params: { kind: 'uuid-v4' } },
    { slug: 'ulid-generator', mode: 'generate', params: { kind: 'ulid' } },
  ],
  modes: [
    defineMode({
      id: 'generate',
      title: 'Generate',
      input: v.object({
        kind: v.picklist(kinds),
        count: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1000)), 1),
        namespace: v.optional(v.pipe(v.string(), v.uuid())),
        name: v.optional(v.string()),
      }),
      output: v.object({ ids: v.array(v.string()) }),
      runsOn: 'browser',
      urlFields: ['kind', 'count'],
      persistFields: ['kind', 'count'],
      example: { kind: 'uuid-v7', count: 3 },
      run: ({ kind, count, namespace, name }, deps) => ({
        ids: generateIds(
          {
            kind,
            count,
            ...(namespace === undefined ? {} : { namespace }),
            ...(name === undefined ? {} : { name }),
          },
          deps,
        ),
      }),
    }),
    defineMode({
      id: 'inspect',
      title: 'Inspect',
      input: v.object({ id: v.pipe(v.string(), v.maxLength(256)) }),
      output: v.object({
        kind: v.picklist(['uuid', 'ulid', 'unknown']),
        version: v.optional(v.number()),
        timestamp: v.optional(v.string()),
      }),
      runsOn: 'browser',
      example: { id: '019b7e7c-4d3e-7a5b-9c1f-2e8d6a4b0c13' },
      run: ({ id }) => inspectId(id),
    }),
  ],
});
