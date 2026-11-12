import { lookupDns, ToolError } from '@tooly/core';
import * as v from 'valibot';
import { defineMode, defineTool } from '../../contract.ts';

const recordType = v.picklist(['A', 'AAAA', 'CNAME', 'MX', 'NS', 'TXT', 'SOA', 'CAA', 'SRV', 'PTR']);

const input = v.object({
  name: v.pipe(v.string(), v.minLength(1), v.maxLength(253)),
  types: v.optional(v.pipe(v.array(recordType), v.minLength(1), v.maxLength(10)), ['A', 'AAAA']),
});

const output = v.object({
  name: v.string(),
  results: v.array(
    v.object({
      type: recordType,
      records: v.array(v.string()),
      error: v.optional(v.picklist(['not-found', 'timeout', 'failed'])),
    }),
  ),
});

export const dnsLookupTool = defineTool({
  slug: 'dns-lookup',
  name: 'DNS lookup',
  description: 'Look up A, AAAA, CNAME, MX, NS, TXT, SOA, CAA, SRV and PTR records for a hostname.',
  category: 'network',
  keywords: ['dns', 'lookup', 'resolve', 'record', 'mx', 'txt', 'nameserver', 'dig'],
  aliases: [],
  modes: [
    defineMode({
      id: 'lookup',
      title: 'Lookup',
      input,
      output,
      runsOn: 'server',
      urlFields: ['name', 'types'],
      example: { name: 'example.com', types: ['A', 'MX'] },
      run: async (parsed, deps) => {
        if (!deps.dns) {
          throw new ToolError('dns-unavailable', 'DNS lookups are not available in this environment.');
        }
        return await lookupDns(parsed, deps.dns);
      },
    }),
  ],
});
